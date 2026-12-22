import { randomBytes } from "node:crypto";
import { z } from "zod";
import { databasePool } from "../postgres/client";
import { readResearchJson } from "../request-body";
import {
  encryptKey,
  equal,
  hash,
  ownerCode,
  passwordDigest,
  providers,
  readModel,
} from "./credentials";
import {
  acceptingMembers,
  audit,
  canRegister,
  getSettings,
  identityTransaction,
  initializeIdentity,
  isOpenTest,
} from "./identity";
import { PROBE, runAs } from "./scope";

// Ports do not isolate cookies. Keep the Windows preview independent from the classroom.
const cookie = () => (isOpenTest() ? "__Host-OpenHaiTrial" : "__Host-OpenHai");
const defaultTTL = 12 * 60 * 60;
const rememberedTTL = 7 * 24 * 60 * 60;
const tag = (token: string) => hash("tag:" + token).slice(0, 24);
type Account = {
  id: string;
  username: string;
  admin: boolean;
  provider: string;
  model: string;
  encrypted: string;
};
type Login = Account & { digest: string };
const response = (
  body: unknown,
  status = 200,
  token?: string,
  ttl = defaultTTL,
) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      ...(token === undefined
        ? {}
        : {
            "Set-Cookie":
              cookie() +
              "=" +
              token +
              "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" +
              (token ? ttl : 0),
          }),
    },
  });
const problem = (message: string, status: number) =>
  response({ error: message }, status);
const expired = () => problem("请重新登录个人工作区。", 401);
async function profile(row: Account | undefined, token = "") {
  const policy = await getSettings();
  return {
    registrationOpen: acceptingMembers(policy),
    adminReady: policy.adminReady,
    openTest: isOpenTest(),
    maxPdfMB: policy.adminReady || isOpenTest() ? policy.maxPdfMB : 100,
    user: row
      ? {
          username: row.username,
          admin: row.admin,
          legacy: row.id === "legacy",
          configured: !!row.encrypted,
          model: row.model,
          provider: row.provider,
          sessionTag: tag(token),
        }
      : null,
    providers: providers.map(({ id, label, model }) => ({ id, label, model })),
  };
}

function readToken(request: Request) {
  const pattern = new RegExp(`(?:^|;\\s*)${cookie()}=([a-f0-9]{64})(?:;|$)`);
  return request.headers.get("cookie")?.match(pattern)?.[1] ?? "";
}
async function lookup(token: string) {
  if (!token) return;
  await initializeIdentity();
  const result = await databasePool().query<Account>(
    `SELECT a.id,a.username,a.provider,a.model,a.encrypted,a.admin
       FROM openhai_identity.sessions s JOIN openhai_identity.accounts a ON a.id=s.account
       WHERE s.token=$1 AND s.expires>now() AND NOT a.disabled`,
    [hash(token)],
  );
  return result.rows[0];
}
function samePage(request: Request, token: string) {
  const given = request.headers.get("x-session-tag");
  return (
    (given === null && ["HEAD", "GET"].includes(request.method)) ||
    given === tag(token)
  );
}
function localRequest(request: Request) {
  const host = request.headers.get("host");
  if (!host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host))
    return false;
  if (["GET", "HEAD"].includes(request.method)) return true;
  return (
    request.headers.get("origin") === "http://" + host &&
    request.headers.get("sec-fetch-site") !== "cross-site"
  );
}
export async function withAccount(
  request: Request,
  action: () => Promise<Response>,
): Promise<Response> {
  if (!localRequest(request)) return problem("请求来源无效。", 403);
  // Only the internal Docker probe lacks the gateway marker. It cannot select a workspace.
  if (
    request.method === "GET" &&
    new URL(request.url).pathname === "/api/research/health" &&
    !request.headers.has("x-openhai-gateway") &&
    !readToken(request)
  ) {
    // The local CLI provisions the administrator after this probe succeeds.
    await initializeIdentity();
    return runAs({ id: PROBE, model: null }, action);
  }
  const token = readToken(request);
  if (!token || !samePage(request, token)) return expired();
  try {
    const row = await lookup(token);
    if (!row) return expired();
    const model = readModel(row.id, row.provider, row.model, row.encrypted);
    return await runAs({ id: row.id, model }, action);
  } catch {
    return problem("个人工作区暂不可用，请稍后再试或重新配置个人模型。", 503);
  }
}

export async function withAdministrator(
  request: Request,
  action: () => Promise<Response>,
) {
  if (!localRequest(request)) return problem("请求来源无效。", 403);
  const token = readToken(request);
  if (!token || request.headers.get("x-session-tag") !== tag(token))
    return expired();
  try {
    const user = await lookup(token);
    if (!user) return expired();
    if (!user.admin) return problem("需要管理员权限。", 403);
    return await action();
  } catch {
    return problem("管理服务暂时不可用，请稍后重试。", 503);
  }
}

const credentials = {
  username: z
    .string()
    .trim()
    .normalize("NFKC")
    .regex(/^[\p{Script=Han}a-zA-Z0-9_.-]{3,32}$/u),
  password: z
    .string()
    .min(12)
    .max(128)
    .refine((s) => !!s.trim()),
};
const identity = z.union([
  z
    .object({
      ...credentials,
      action: z.enum(["register", "login"]),
      ownerCode: z.string().trim().max(128).optional(),
      remember: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      ...credentials,
      action: z.literal("reset"),
      code: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[0-9a-f]{24}$/),
    })
    .strict(),
]);

const personalKey = z
  .object({
    provider: z.string().max(48),
    model: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/),
    apiKey: z
      .string()
      .trim()
      .regex(/^[!-~]{8,1024}$/),
  })
  .strict();
const attempts = new Map<string, { until: number; count: number }>();
let hashing = 0;
type Attempt = z.infer<typeof identity>;
type SignIn = Exclude<Attempt, { action: "reset" }>;

async function reset(name: string, code: string, password: string) {
  const digest = await passwordDigest(password);
  return identityTransaction(async (client) => {
    // A concurrent second redemption must see the cleared hash. Keep documents
    // but remove model billing credentials when access changes by recovery.
    const result = await client.query<{ id: string; username: string }>(
      `
      UPDATE openhai_identity.accounts
         SET digest=$1, reset_hash=NULL, reset_expires=NULL,
             provider='', model='', encrypted=''
       WHERE normalized=$2 AND reset_hash=$3 AND reset_expires>clock_timestamp()
         AND NOT admin AND NOT disabled AND id<>'legacy'
       RETURNING id, username`,
      [digest, name, hash(code)],
    );
    const user = result.rows[0];
    if (!user) return problem("重置码无效或已过期。", 400);
    await client.query(
      "DELETE FROM openhai_identity.sessions WHERE account=$1",
      [user.id],
    );
    await audit(client, "password_changed", user.username);
    return response({ ok: true });
  });
}

const invalidLogin = () => problem("用户名或密码不正确，或账户暂不可用。", 401);
async function signIn(input: SignIn, old: string) {
  const { username, password, action } = input;
  const name = username.toLowerCase();
  const creating = action === "register";
  const legacy = name === "owner";
  const ttl = input.remember ? rememberedTTL : defaultTTL;
  if (creating) {
    if (
      name === "admin" ||
      (legacy && (isOpenTest() || !equal(input.ownerCode || "", ownerCode())))
    )
      return problem("该名称为系统保留，请使用其他用户名。", 403);
    if (!legacy && !acceptingMembers(await getSettings()))
      return problem("暂不接受新注册，请联系管理员。", 403);
  }
  const saved = creating
    ? undefined
    : (
        await databasePool().query<Login>(
          "SELECT id,username,digest,provider,model,encrypted,admin FROM openhai_identity.accounts WHERE normalized=$1",
          [name],
        )
      ).rows[0];
  // Keep the password work outside database locks and also do it for unknown names.
  const computed = await passwordDigest(password, saved?.digest.split(".")[0]);
  if (!creating && (!equal(computed, saved?.digest ?? "") || !saved))
    return invalidLogin();

  const token = randomBytes(32).toString("hex");
  const result = await identityTransaction(async (client) => {
    let user: Account;
    if (creating) {
      if (!legacy && !(await canRegister(client)))
        return problem("暂不接受新注册，请联系管理员。", 403);
      const id = legacy ? "legacy" : randomBytes(16).toString("hex");
      const inserted = await client.query<Account>(
        `INSERT INTO openhai_identity.accounts(id,username,normalized,digest,last_login)
         VALUES ($1,$2,$3,$4,now()) ON CONFLICT DO NOTHING
         RETURNING id, username, provider, model, encrypted, admin`,
        [id, username, name, computed],
      );
      if (!inserted.rowCount)
        return problem("此用户名已被使用，请更换或直接登录。", 409);
      user = inserted.rows[0];
      await audit(client, "register", username);
    } else {
      // Serialize with disable/reset. Never issue a new session on a stale digest.
      const found = await client.query<Account>(
        `UPDATE openhai_identity.accounts SET last_login=now()
         WHERE normalized=$1 AND digest=$2 AND NOT disabled
           AND (reset_expires IS NULL OR reset_expires<=now())
         RETURNING id,username,provider,model,encrypted,admin`,
        [name, computed],
      );
      if (!found.rowCount) return invalidLogin();
      user = found.rows[0];
    }
    await client.query(
      "DELETE FROM openhai_identity.sessions WHERE expires<=now() OR token=$1",
      [hash(old)],
    );
    await client.query(
      "INSERT INTO openhai_identity.sessions(token,account,expires) VALUES($1,$2,now()+$3*interval '1 second')",
      [hash(token), user.id, ttl],
    );
    return user;
  });
  if (result instanceof Response) return result;
  return response(await profile(result, token), 200, token, ttl);
}

async function authenticate(input: Attempt, old: string) {
  const name = input.username.toLowerCase();
  const key = input.action + ":" + name;
  const now = Date.now();
  const limited = attempts.get(key);
  if (hashing >= 4 || (limited && limited.until > now && limited.count >= 8))
    return problem("尝试过于频繁，请稍后再试。", 429);
  if (attempts.size >= 2000) {
    for (const [key, entry] of attempts)
      if (entry.until <= now) attempts.delete(key);
    if (attempts.size >= 2000 && !limited) return problem("请稍后重试。", 429);
  }
  const budget =
    limited && limited.until > now
      ? limited
      : { until: now + 60_000, count: 0 };
  budget.count++;
  attempts.set(key, budget);
  hashing++;
  try {
    const result =
      input.action === "reset"
        ? await reset(name, input.code, input.password)
        : await signIn(input, old);
    if (result.ok) {
      attempts.delete(key);
      if (input.action === "reset") attempts.delete("login:" + name);
    }
    return result;
  } finally {
    hashing--;
  }
}

export async function handleAccount(request: Request): Promise<Response> {
  if (!localRequest(request)) return problem("请求来源无效。", 403);
  const token = readToken(request);
  try {
    await initializeIdentity();
    if (request.method === "GET")
      return response(await profile(await lookup(token), token));
    const body =
      request.method === "DELETE"
        ? null
        : await readResearchJson(request, 8192).catch(() => null);
    if (request.method === "POST") {
      if (
        z
          .object({ action: z.literal("logout") })
          .strict()
          .safeParse(body).success
      ) {
        if (!token || !samePage(request, token)) return expired();
        await databasePool().query(
          "DELETE FROM openhai_identity.sessions WHERE token=$1",
          [hash(token)],
        );
        return response(await profile(undefined), 200, "");
      }
      const parsed = identity.safeParse(body);
      if (
        !parsed.success &&
        body &&
        typeof body === "object" &&
        "action" in body &&
        body.action === "reset"
      )
        return problem("请检查用户名、重置码和新密码。", 400);
      if (!parsed.success)
        return problem(
          "用户名需为 3–32 个允许的字符，密码需为 12–128 个字符。",
          400,
        );
      return await authenticate(parsed.data, token);
    }
    const account = await lookup(token);
    if (!account || !samePage(request, token)) return expired();
    let key = "",
      provider = "",
      model = "";
    if (request.method === "PUT") {
      const parsed = personalKey.safeParse(body);
      if (
        !parsed.success ||
        !providers.some((item) => item.id === parsed.data.provider)
      )
        return problem("请核对提供商、模型名称和密钥格式。", 400);
      provider = parsed.data.provider;
      model = parsed.data.model;
      key = encryptKey(account.id, provider, model, parsed.data.apiKey);
    } else if (request.method !== "DELETE")
      return problem("不支持的操作。", 405);
    const updated = await identityTransaction(async (client) => {
      // Wait for an in-flight disable/reset before rechecking this session.
      await client.query(
        "SELECT id FROM openhai_identity.accounts WHERE id=$1 FOR UPDATE",
        [account.id],
      );
      return client.query(
        `UPDATE openhai_identity.accounts SET provider=$1,model=$2,encrypted=$3
         WHERE id=$4 AND NOT disabled AND EXISTS (
         SELECT FROM openhai_identity.sessions WHERE token=$5 AND account=$4 AND expires>now())`,
        [provider, model, key, account.id, hash(token)],
      );
    });
    if (!updated.rowCount) return expired();
    return response(
      await profile({ ...account, provider, model, encrypted: key }, token),
    );
  } catch {
    return problem("暂时无法完成账户操作，请稍后重试。", 503);
  }
}

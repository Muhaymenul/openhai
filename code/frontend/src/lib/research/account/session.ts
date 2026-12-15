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
import { PROBE, runAs } from "./scope";

const cookie = "__Host-OpenHai";
const ttl = 12 * 60 * 60;
const tag = (token: string) => hash("tag:" + token).slice(0, 24);
type Account = {
  id: string;
  username: string;
  provider: string;
  model: string;
  encrypted: string;
};
type Login = Account & { digest: string };
const response = (body: unknown, status = 200, token?: string) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      ...(token === undefined
        ? {}
        : {
            "Set-Cookie":
              cookie +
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
function profile(row: Account | undefined, token = "") {
  return {
    user: row
      ? {
          username: row.username,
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

// The authority for accounts and sessions is separate from every document schema.
let ready: Promise<void> | undefined;
async function initialize() {
  ready ??= (async () => {
    const client = await databasePool().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('openhai-identity-v1'))",
      );
      await client.query(`
        CREATE SCHEMA IF NOT EXISTS openhai_identity;
        CREATE TABLE IF NOT EXISTS openhai_identity.accounts (
          id text PRIMARY KEY CHECK (id = 'legacy' OR id ~ '^[0-9a-f]{32}$'),
          username text NOT NULL, normalized text NOT NULL UNIQUE, digest text NOT NULL,
          provider text NOT NULL DEFAULT '', model text NOT NULL DEFAULT '', encrypted text NOT NULL DEFAULT '',
          created timestamptz NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS openhai_identity.sessions (
          token text PRIMARY KEY, account text NOT NULL REFERENCES openhai_identity.accounts(id) ON DELETE CASCADE,
          expires timestamptz NOT NULL
        );
        CREATE INDEX IF NOT EXISTS account_sessions_expiration ON openhai_identity.sessions(expires);
      `);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  })().catch((error: unknown) => {
    ready = undefined;
    throw error;
  });
  return ready;
}
function readToken(request: Request) {
  return (
    request.headers
      .get("cookie")
      ?.match(/(?:^|;\s*)__Host-OpenHai=([a-f0-9]{64})(?:;|$)/)?.[1] ?? ""
  );
}
async function lookup(token: string) {
  if (!token) return;
  await initialize();
  const result = await databasePool().query<Account>(
    `SELECT a.id,a.username,a.provider,a.model,a.encrypted
       FROM openhai_identity.sessions s JOIN openhai_identity.accounts a ON a.id=s.account
       WHERE s.token=$1 AND s.expires>now()`,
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
  )
    return runAs({ id: PROBE, model: null }, action);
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

const identity = z
  .object({
    action: z.enum(["register", "login"]),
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
    ownerCode: z.string().trim().max(128).optional(),
  })
  .strict();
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
async function authenticate(input: z.infer<typeof identity>, old: string) {
  const { username, password, action } = input;
  const name = username.toLowerCase();
  const now = Date.now();
  const limited = attempts.get(name);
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
  attempts.set(name, budget);
  hashing++;
  let user: Account;
  try {
    const db = databasePool();
    if (action === "register") {
      if (name === "owner" && !equal(input.ownerCode || "", ownerCode()))
        return problem("管理员领取码无效。普通成员请使用其他用户名。", 403);
      const id = name === "owner" ? "legacy" : randomBytes(16).toString("hex");
      const result = await db.query<Account>(
        `INSERT INTO openhai_identity.accounts(id,username,normalized,digest) VALUES ($1,$2,$3,$4)
        ON CONFLICT DO NOTHING RETURNING id, username, provider, model, encrypted`,
        [id, username, name, await passwordDigest(password)],
      );
      if (!result.rowCount)
        return problem("此用户名已被使用，请更换或直接登录。", 409);
      user = result.rows[0];
    } else {
      const result = await db.query<Login>(
        "SELECT id,username,digest,provider,model,encrypted FROM openhai_identity.accounts WHERE normalized=$1",
        [name],
      );
      const saved = result.rows[0];
      const computed = await passwordDigest(
        password,
        saved?.digest.split(".")[0],
      );
      if (!equal(computed, saved?.digest ?? "") || !saved)
        return problem("用户名或密码不正确。", 401);
      user = saved;
    }
  } finally {
    hashing--;
  }
  attempts.delete(name);
  const token = randomBytes(32).toString("hex");
  await databasePool().query(
    "DELETE FROM openhai_identity.sessions WHERE expires<=now() OR token=$1",
    [hash(old)],
  );
  await databasePool().query(
    "INSERT INTO openhai_identity.sessions VALUES($1,$2,now()+$3*interval '1 second')",
    [hash(token), user.id, ttl],
  );
  return response(profile(user, token), 200, token);
}

export async function handleAccount(request: Request): Promise<Response> {
  if (!localRequest(request)) return problem("请求来源无效。", 403);
  const token = readToken(request);
  try {
    await initialize();
    if (request.method === "GET")
      return response(profile(await lookup(token), token));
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
        return response(profile(undefined), 200, "");
      }
      const parsed = identity.safeParse(body);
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
    await databasePool().query(
      "UPDATE openhai_identity.accounts SET provider=$1,model=$2,encrypted=$3 WHERE id=$4",
      [provider, model, key, account.id],
    );
    return response(
      profile({ ...account, provider, model, encrypted: key }, token),
    );
  } catch {
    return problem("暂时无法完成账户操作，请稍后重试。", 503);
  }
}

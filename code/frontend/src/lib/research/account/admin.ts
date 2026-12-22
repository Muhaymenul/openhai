import { randomBytes } from "node:crypto";
import { z } from "zod";
import { databasePool } from "../postgres/client";
import { readResearchJson } from "../request-body";
import { hash } from "./credentials";
import { audit, getSettings, identityTransaction } from "./identity";
import { operations, requestBackup } from "./operations";
import { accountUsage } from "./quota";
import { withAdministrator } from "./session";

const settingsSchema = z
  .object({
    action: z.literal("settings"),
    registrationOpen: z.boolean(),
    maxUsers: z.number().int().min(1).max(500),
    quotaMB: z.number().int().min(1).max(102400),
    maxPdfMB: z.number().int().min(1).max(100),
  })
  .strict()
  .refine((input) => input.maxPdfMB <= input.quotaMB);
const memberSchema = z
  .object({
    action: z.enum(["disable", "enable", "reset"]),
    id: z.string().regex(/^(?:[a-f0-9]{32}|legacy)$/),
  })
  .strict();
const command = z.union([
  settingsSchema,
  memberSchema,
  z
    .object({
      action: z.literal("backup"),
    })
    .strict(),
]);

const reply = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

type Member = {
  id: string;
  username: string;
  admin: boolean;
  disabled: boolean;
  created: Date;
  lastLogin: Date | null;
  active: boolean;
};

async function overview() {
  // Return only operational metadata. Never read personal model settings,
  // password hashes or any title, note, prompt or document contents here.
  const [members, settings, events, state] = await Promise.all([
    databasePool().query<Member>(`
      SELECT id, username, admin, disabled, created, last_login AS "lastLogin",
             NOT disabled AND EXISTS (
               SELECT FROM openhai_identity.sessions WHERE account=a.id AND expires>now()
             ) AS active
      FROM openhai_identity.accounts a ORDER BY created DESC, id`),
    getSettings(),
    databasePool().query<{ at: Date; action: string; target: string }>(
      "SELECT at, action, target FROM openhai_identity.events ORDER BY seq DESC LIMIT 50",
    ),
    operations(),
  ]);
  // Bound disk reads during admin refreshes, even when many students enrolled.
  const users = [];
  for (let offset = 0; offset < members.rows.length; offset += 4) {
    const rows = members.rows.slice(offset, offset + 4);
    const batch = await Promise.all(
      rows.map(async (member) => {
        const { bytes, papers } = await accountUsage(member.id);
        return { ...member, bytes, papers };
      }),
    );
    users.push(...batch);
  }
  const { registrationOpen, maxUsers, quotaMB, maxPdfMB } = settings;
  return reply({
    users,
    settings: { registrationOpen, maxUsers, quotaMB, maxPdfMB },
    events: events.rows,
    ...state,
  });
}

async function editMember({ action, id }: z.infer<typeof memberSchema>) {
  return identityTransaction(async (client) => {
    const target = (
      await client.query<Pick<Member, "username" | "admin" | "disabled">>(
        "SELECT username,admin,disabled FROM openhai_identity.accounts WHERE id=$1 FOR UPDATE",
        [id],
      )
    ).rows[0];
    if (!target) return reply({ error: "未找到这个账户。" }, 404);
    if (target.admin || id === "legacy")
      return reply({ error: "系统账户只能由服务器维护者管理。" }, 403);

    let code: string | undefined;
    if (action === "reset") {
      if (target.disabled)
        return reply({ error: "请先恢复账户再重置密码。" }, 409);
      code = randomBytes(12).toString("hex");
      await client.query(
        `UPDATE openhai_identity.accounts SET reset_hash=$1, reset_expires=now()+interval '15 minutes'
         WHERE id=$2`,
        [hash(code), id],
      );
    } else {
      const disable = action === "disable";
      if (target.disabled === disable) return reply({ ok: true });
      await client.query(
        "UPDATE openhai_identity.accounts SET disabled=$1,reset_hash=NULL,reset_expires=NULL WHERE id=$2",
        [disable, id],
      );
    }
    await client.query(
      "DELETE FROM openhai_identity.sessions WHERE account=$1",
      [id],
    );
    await audit(client, action, target.username);
    return reply({ ok: true, code });
  });
}

async function updateSettings(input: z.infer<typeof settingsSchema>) {
  return identityTransaction(async (client) => {
    const { registrationOpen, maxUsers, quotaMB, maxPdfMB } = input;
    await client.query(
      `UPDATE openhai_identity.settings
       SET registration_open=$1,max_users=$2,quota_mb=$3,max_pdf_mb=$4 WHERE singleton`,
      [registrationOpen, maxUsers, quotaMB, maxPdfMB],
    );
    await audit(
      client,
      "settings",
      `${registrationOpen ? "开放注册" : "暂停注册"} · ${maxUsers} 人 · 每人 ${quotaMB} MB · 单篇 ${maxPdfMB} MB`,
    );
    return reply({ ok: true });
  });
}

export async function handleAdmin(request: Request): Promise<Response> {
  return withAdministrator(request, async () => {
    if (request.method === "GET") return overview();
    if (request.method !== "POST")
      return reply({ error: "不支持的操作。" }, 405);
    const body = await readResearchJson(request, 2048).catch(() => null);
    const parsed = command.safeParse(body);
    if (!parsed.success)
      return reply({ error: "请检查管理操作及数值范围。" }, 400);
    const input = parsed.data;
    switch (input.action) {
      case "settings":
        return updateSettings(input);
      case "backup":
        try {
          await requestBackup();
        } catch {
          return reply(
            { error: "当前无法创建备份，请检查备份服务或稍后重试。" },
            409,
          );
        }
        await identityTransaction((client) =>
          audit(client, "backup", "提交备份请求"),
        );
        return reply({ ok: true });
      default:
        return editMember(input);
    }
  });
}

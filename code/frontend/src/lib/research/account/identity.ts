import type { PoolClient } from "pg";
import { databasePool } from "../postgres/client";

export const isOpenTest = () => process.env.OPENHAI_ACCESS === "public-test";

export async function identityTransaction<T>(
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await databasePool().connect();
  let failed = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    failed = true;
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release(failed);
  }
}

// Identity is global. Never depend on a reader's current PostgreSQL search_path.
let ready: Promise<void> | undefined;
export function initializeIdentity() {
  ready ??= identityTransaction(async (client) => {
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
      ALTER TABLE openhai_identity.accounts
        ADD COLUMN IF NOT EXISTS admin boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS disabled boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS last_login timestamptz,
        ADD COLUMN IF NOT EXISTS reset_hash text,
        ADD COLUMN IF NOT EXISTS reset_expires timestamptz;
      CREATE UNIQUE INDEX IF NOT EXISTS single_administrator
        ON openhai_identity.accounts(admin) WHERE admin;
      CREATE TABLE IF NOT EXISTS openhai_identity.sessions (
        token text PRIMARY KEY, account text NOT NULL REFERENCES openhai_identity.accounts(id) ON DELETE CASCADE,
        expires timestamptz NOT NULL
      );
      CREATE INDEX IF NOT EXISTS account_sessions_expiration ON openhai_identity.sessions(expires);
      CREATE INDEX IF NOT EXISTS account_sessions_by_member ON openhai_identity.sessions(account);
      CREATE TABLE IF NOT EXISTS openhai_identity.settings (
        singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
        registration_open boolean NOT NULL DEFAULT true,
        max_users integer NOT NULL DEFAULT 30 CHECK(max_users BETWEEN 1 AND 500),
        quota_mb integer NOT NULL DEFAULT 500 CHECK(quota_mb BETWEEN 1 AND 102400),
        max_pdf_mb integer NOT NULL DEFAULT 50 CHECK(max_pdf_mb BETWEEN 1 AND 100 AND max_pdf_mb <= quota_mb)
      );
      INSERT INTO openhai_identity.settings(singleton) VALUES (true) ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS openhai_identity.events (
        seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        at timestamptz NOT NULL DEFAULT now(),
        action text NOT NULL,
        target text NOT NULL
      );
    `);
  }).catch((error: unknown) => {
    ready = undefined;
    throw error;
  });
  return ready;
}

type Policy = {
  registrationOpen: boolean;
  maxUsers: number;
  quotaMB: number;
  maxPdfMB: number;
  adminReady: boolean;
  members: number;
};

export async function getSettings(client?: PoolClient) {
  if (!client) await initializeIdentity();
  const result = await (client ?? databasePool()).query<Policy>(`
    SELECT registration_open AS "registrationOpen", max_users AS "maxUsers",
           quota_mb AS "quotaMB", max_pdf_mb AS "maxPdfMB",
           EXISTS (SELECT FROM openhai_identity.accounts WHERE admin AND NOT disabled) AS "adminReady",
           (SELECT count(*)::int FROM openhai_identity.accounts WHERE NOT admin AND id <> 'legacy') AS members
    FROM openhai_identity.settings WHERE singleton
  `);
  if (!result.rows[0]) throw new Error("缺少账户配置。");
  return result.rows[0];
}

export function acceptingMembers(policy: Policy) {
  if (!policy.adminReady) return !isOpenTest();
  return policy.registrationOpen && policy.members < policy.maxUsers;
}

// Hold this row through the insert. The second statement obtains a fresh
// READ COMMITTED snapshot after any earlier registration or policy edit.
export async function canRegister(client: PoolClient) {
  await client.query(
    "SELECT singleton FROM openhai_identity.settings WHERE singleton FOR UPDATE",
  );
  return acceptingMembers(await getSettings(client));
}

export async function audit(
  client: PoolClient,
  action: string,
  target: string,
) {
  await client.query(
    "INSERT INTO openhai_identity.events(action, target) VALUES ($1,$2)",
    [action, target],
  );
  await client.query(`
    DELETE FROM openhai_identity.events
    WHERE seq <= (SELECT max(seq) - 1000 FROM openhai_identity.events)
  `);
}

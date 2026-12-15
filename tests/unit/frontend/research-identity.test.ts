import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runAs } from "@/lib/research/account/scope";
import {
  readModel,
  encryptKey,
  passwordDigest,
  ownerCode,
} from "@/lib/research/account/credentials";
import { dataRoot } from "@/lib/data-dir";
import { databaseSchema } from "@/lib/research/postgres/client";
import { getResearchDataDir } from "@/lib/research/store";
import { withAccount } from "@/lib/research/account/session";

beforeEach(() => {
  vi.stubEnv("RESEARCH_RPC_TOKEN", randomBytes(32).toString("hex"));
  vi.stubEnv("RESEARCH_DATABASE_PASSWORD", randomBytes(32).toString("hex"));
});
afterEach(() => vi.unstubAllEnvs());

it("uses different salts, verifies by salt and has a distinct ownership proof", async () => {
  const text = "synthetic secret test";
  const first = await passwordDigest(text);
  expect(await passwordDigest(text)).not.toBe(first);
  expect(await passwordDigest(text, first.split(".")[0])).toBe(first);
  expect(ownerCode()).not.toBe(process.env.RESEARCH_RPC_TOKEN);
});
it("authenticates ciphertext and binds it to the account, destination and model", () => {
  const key = randomBytes(24).toString("hex");
  const id = "1".repeat(32);
  const enc = () => encryptKey(id, "ecnu", "ecnu-plus", key);
  const value = enc();
  expect(value).not.toContain(key);
  expect(enc()).not.toBe(value);
  expect(readModel(id, "ecnu", "ecnu-plus", value)?.apiKey).toBe(key);
  expect(() => readModel("legacy", "ecnu", "ecnu-plus", value)).toThrow();
  expect(() => readModel(id, "deepseek", "ecnu-plus", value)).toThrow();
  expect(() => readModel(id, "ecnu", "other", value)).toThrow();
  expect(() =>
    readModel(id, "ecnu", "ecnu-plus", value.slice(0, -6)),
  ).toThrow();
});
it("keeps concurrent SQL and file contexts separate across awaits", async () => {
  const ids = ["a".repeat(32), "b".repeat(32)];
  const old = [dataRoot(), getResearchDataDir()];
  await Promise.all(
    ids.map((id) =>
      runAs({ id, model: null }, async () => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        expect(databaseSchema()).toBe("reader_" + id);
        expect(dataRoot()).toContain(id);
        expect(getResearchDataDir()).toContain(id);
      }),
    ),
  );
  expect(
    runAs({ id: "legacy", model: null }, () => [
      dataRoot(),
      getResearchDataDir(),
    ]),
  ).toEqual(old);
  expect(() => runAs({ id: "../legacy", model: null }, dataRoot)).toThrow();
});
it("keeps the internal health probe separate from member access", async () => {
  const run = vi.fn(async () => Response.json({ ok: true }));
  for (const path of [
    "health",
    "papers",
    "graph",
    "planner",
    "synthesis",
    "discovery",
  ]) {
    const response = await withAccount(
      new Request("http://127.0.0.1:3000/api/research/" + path, {
        headers: { host: "127.0.0.1:3000", "x-openhai-gateway": "1" },
      }),
      run,
    );
    expect(response.status).toBe(401);
  }
  expect(run).not.toHaveBeenCalled();
});

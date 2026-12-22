import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/research/admin/route";
import { handleAccount } from "@/lib/research/account/session";
import {
  acceptingMembers,
  canRegister,
  getSettings,
} from "@/lib/research/account/identity";
import { hash } from "@/lib/research/account/credentials";

const { lookup, query, queue } = vi.hoisted(() => ({
  lookup: vi.fn(),
  query: vi.fn(),
  queue: vi.fn(),
}));
vi.mock("@/lib/research/postgres/client", () => ({
  databasePool: () => ({
    connect: async () => ({ query, release: vi.fn() }),
    query: lookup,
  }),
}));
vi.mock("@/lib/research/account/quota", () => ({ accountUsage: vi.fn() }));
vi.mock("@/lib/research/account/operations", () => ({
  operations: vi.fn(),
  requestBackup: queue,
}));
vi.mock("@/lib/research/store", () => ({
  ResearchError: class extends Error {},
}));

const token = "a".repeat(64);
const tag = hash("tag:" + token).slice(0, 24);
const origin = "http://localhost:3000";
const id = "b".repeat(32);
const admin = { id: "c".repeat(32), username: "admin", admin: true };
const standard = { id, username: "student", admin: false };
const policy = {
  registrationOpen: true,
  maxUsers: 30,
  members: 29,
  adminReady: true,
  quotaMB: 500,
  maxPdfMB: 50,
};
function send(
  data?: unknown,
  headers: Record<string, string> = {},
  endpoint = "admin",
) {
  const write = data !== undefined;
  return new Request(origin + "/api/research/" + endpoint, {
    method: write ? "POST" : "GET",
    headers: {
      host: "localhost:3000",
      origin,
      cookie: "__Host-OpenHaiTrial=" + token,
      "x-session-tag": tag,
      ...headers,
    },
    body: write ? JSON.stringify(data) : undefined,
  });
}
beforeEach(() => {
  vi.stubEnv("OPENHAI_ACCESS", "public-test");
  lookup.mockReset().mockResolvedValue({ rows: [admin] });
  query.mockReset().mockResolvedValue({ rows: [] });
  queue.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("registration policy", () => {
  it("waits for an administrator on a public deployment and retains the original local flow", () => {
    const empty = { ...policy, adminReady: false };
    expect(acceptingMembers(empty)).toBe(false);
    expect(acceptingMembers(policy)).toBe(true);
    expect(acceptingMembers({ ...policy, members: 30 })).toBe(false);
    expect(acceptingMembers({ ...policy, registrationOpen: false })).toBe(
      false,
    );
    vi.stubEnv("OPENHAI_ACCESS", "");
    expect(acceptingMembers(empty)).toBe(true);
  });
  it("reads the capacity again after obtaining the settings row lock", async () => {
    const q = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ...policy, members: 30 }] });
    const poolClient = { query: q } as unknown as NonNullable<
      Parameters<typeof getSettings>[0]
    >;
    expect(await canRegister(poolClient)).toBe(false);
    expect(q.mock.calls[0][0]).toContain("FOR UPDATE");
    expect(q.mock.calls[1][0]).toContain("count(*)");
  });
  it("rejects reserved names, role injection and public legacy claims", async () => {
    const data = {
      action: "register",
      password: "synthetic password",
      username: "reader",
    };
    for (const [input, status] of [
      [{ ...data, username: "ＡＤＭＩＮ" }, 403],
      [{ ...data, username: "OWNER", ownerCode: "test" }, 403],
      [{ ...data, admin: true }, 400],
      [{ ...data, role: "admin" }, 400],
      [{ ...data, remember: "true" }, 400],
    ] as const) {
      expect((await handleAccount(send(input, {}, "account"))).status).toBe(
        status,
      );
    }
    expect(lookup).not.toHaveBeenCalled();
  });
});
describe("administrator checks", () => {
  it("checks the page tag on GET as well as POST and rejects cross-origin writes", async () => {
    expect((await GET(send(undefined, { "x-session-tag": "" }))).status).toBe(
      401,
    );
    expect(
      (await POST(send({ action: "backup" }, { "x-session-tag": "stale" })))
        .status,
    ).toBe(401);
    expect(
      (
        await POST(
          send({ action: "backup" }, { origin: "https://other.example.org" }),
        )
      ).status,
    ).toBe(403);
    expect(lookup).not.toHaveBeenCalled();
    expect(queue).not.toHaveBeenCalled();
  });
  it("does not accept a classroom cookie on the public preview", async () => {
    const res = await GET(
      send(undefined, { cookie: "__Host-OpenHai=" + token }),
    );
    expect(res.status).toBe(401);
    expect(lookup).not.toHaveBeenCalled();
  });
  it("requires a current server-side role even with a valid cookie and tag", async () => {
    lookup.mockResolvedValue({ rows: [standard] });
    expect((await POST(send({ action: "backup" }))).status).toBe(403);
    expect((await GET(send())).status).toBe(403);
    lookup.mockResolvedValue({ rows: [] });
    expect((await GET(send())).status).toBe(401);
    expect(queue).not.toHaveBeenCalled();
  });
  it("rejects oversized or inconsistent limits and extra fields", async () => {
    const settings = {
      action: "settings",
      registrationOpen: true,
      maxUsers: 30,
      quotaMB: 500,
      maxPdfMB: 50,
    };
    for (const data of [
      { ...settings, maxPdfMB: 101 },
      { ...settings, quotaMB: 20 },
      { ...settings, maxUsers: 0 },
      { ...settings, maxUsers: 2.1 },
      { action: "backup", path: "not allowed" },
    ])
      expect((await POST(send(data))).status).toBe(400);
    expect(queue).not.toHaveBeenCalled();
  });
  it("protects the administrator and historical owner from all account actions", async () => {
    for (const target of [admin, { ...standard, id: "legacy" }]) {
      query.mockResolvedValue({ rows: [target] });
      for (const action of ["enable", "disable", "reset"])
        expect((await POST(send({ action, id: target.id }))).status).toBe(403);
    }
  });
  it("persists only the code digest and revokes all sessions", async () => {
    query.mockResolvedValue({ rows: [standard] });
    const response = await POST(send({ action: "reset", id }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const { code } = await response.json();
    expect(code).toMatch(/^[0-9a-f]{24}$/);
    const log = JSON.stringify(query.mock.calls);
    expect(log).not.toContain(code);
    expect(log).toContain(hash(code));
    expect(log).toContain("DELETE FROM openhai_identity.sessions");
  });
  it("does not expose worker details when a backup request fails", async () => {
    queue.mockRejectedValue(new Error("sensitive backend path"));
    const response = await POST(send({ action: "backup" }));
    expect(response.status).toBe(409);
    expect(await response.text()).not.toContain("sensitive");
  });
});

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleResearchRequest } from "@/lib/research/api";
import { getResearchGraph } from "@/lib/research/graph";
import { readResearchJson } from "@/lib/research/request-body";
import { readWorkspace } from "@/lib/research/store";
import { paperflowRpc } from "@/lib/paperflow/transport";

const base = "http://127.0.0.1/api/research/";
let root: string | undefined;
function testWorkspace() {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "openhai-web-"));
  vi.stubEnv("PAPERNOOK_DATA_DIR", root);
  vi.stubEnv("RESEARCH_DATA_DIR", path.join(root, "research"));
}
afterEach(() => {
  vi.unstubAllEnvs();
  if (root) fs.rmSync(root, { recursive: true, force: true });
  root = undefined;
});

describe("personal workspace release", () => {
  it.each([
    ["backup", "GET"],
    ["settings/provider", "POST"],
    ["settings/provider", "PATCH"],
  ])("omits administrative routes %s %s", async (route, method) => {
    testWorkspace();
    const response = await handleResearchRequest(
      new Request(base + route, { method }),
      route.split("/"),
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("retains user preferences without returning server paths", async () => {
    testWorkspace();
    const response = await handleResearchRequest(
      new Request(base + "settings", {
        method: "PATCH",
        body: JSON.stringify({ version: 1, defaultTopic: "教育评价" }),
      }),
      ["settings"],
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.settings.dataLocation).toBe("个人工作区");
    expect(body.settings.defaultTopic).toBe("教育评价");
    expect(JSON.stringify(body)).not.toContain(root);
  });

  it("does not increment the workspace version on unchanged graph reads", async () => {
    testWorkspace();
    const first = await getResearchGraph();
    expect(first.nodes.length).toBeGreaterThan(0);
    const { version } = await readWorkspace();
    expect(await getResearchGraph()).toEqual(first);
    expect((await readWorkspace()).version).toBe(version);
  });
});

describe("bounded JSON reading", () => {
  const content = JSON.stringify({ text: "学习" });
  const length = Buffer.byteLength(content);
  it("decodes UTF-8 split across chunks within the exact limit", async () => {
    const bytes = Buffer.from(content);
    const body = new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    const request = new Request(base, {
      method: "POST",
      body,
      duplex: "half",
    } as RequestInit);
    expect(await readResearchJson(request, length)).toEqual({ text: "学习" });
  });
  it("accounts for actual bytes even when the length header is absent", async () => {
    const request = new Request(base, { method: "POST", body: content });
    expect(request.headers.get("content-length")).toBeNull();
    await expect(readResearchJson(request, length - 1)).rejects.toMatchObject({
      status: 413,
    });
  });
  it("returns a client error on malformed JSON", async () => {
    const request = new Request(base, { method: "POST", body: "{" });
    await expect(readResearchJson(request)).rejects.toMatchObject({ status: 400 });
  });
});

describe("internal analysis client", () => {
  it("requires credentials for a separate service", async () => {
    vi.stubEnv("RESEARCH_RPC_TOKEN", "");
    vi.stubEnv("PAPERFLOW_HOST", "paperflow");
    await expect(paperflowRpc("health")).rejects.toThrow("内部认证");
  });
  it("attaches a top-level token and masks it in service errors", async () => {
    const key = randomUUID();
    vi.stubEnv("RESEARCH_RPC_TOKEN", key);
    vi.stubEnv("PAPERFLOW_HOST", "127.0.0.1");
    const received: { token?: string; params: unknown }[] = [];
    const server = net.createServer((socket) => {
      let data = "";
      socket.setEncoding("utf8");
      socket.on("data", (chunk) => {
        data += chunk;
        if (!data.endsWith("\n")) return;
        const message = JSON.parse(data);
        received.push(message);
        const reply =
          message.method === "health"
            ? { result: { ok: true } }
            : { error: { message: "internal " + key } };
        socket.end(JSON.stringify({ id: message.id, ...reply }) + "\n");
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    try {
      const address = server.address() as net.AddressInfo;
      vi.stubEnv("PAPERFLOW_PORT", String(address.port));
      await expect(paperflowRpc("health")).resolves.toEqual({ ok: true });
      await expect(paperflowRpc("error")).rejects.toThrow("internal [已隐藏]");
      expect(received).toHaveLength(2);
      for (const message of received) {
        expect(message.token).toBe(key);
        expect(message.params).toEqual({});
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});


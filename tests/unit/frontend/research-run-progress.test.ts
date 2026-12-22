import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchRun } from "@/components/research/qa/watch-run";
import { bindWorkspaceSession } from "@/components/research/account/session-fetch";
import { runProgressResponse } from "@/lib/research/run-progress";
import type { ResearchRun } from "@/lib/research/types";

const run: ResearchRun = {
  id: "run-a",
  paperId: "demo-paper",
  mode: "ask",
  status: "running",
  question: "仅此工作区的提问",
  answer: "回答 📖",
  createdAt: "2026-12-16T01:00:00Z",
  updatedAt: "2026-12-16T01:00:01Z",
};

describe("accepted task progress", () => {
  const tag = runProgressResponse(run, null).headers.get("ETag");

  it("returns a bodyless response on an unchanged screen", async () => {
    const next = runProgressResponse({ ...run, updatedAt: "later" }, tag);
    expect(next.status).toBe(304);
    expect(next.headers.get("cache-control")).toContain("no-store");
    expect(await next.text()).toBe("");
  });

  it("transmits only the new suffix for an unchanged prefix, including Unicode", async () => {
    const answer = run.answer.repeat(1000);
    const before = runProgressResponse({ ...run, answer }, null);
    const after = runProgressResponse(
      { ...run, answer: answer + " 第二页 [p.2]" },
      before.headers.get("etag"),
    );
    const delta = await after.text();
    expect(JSON.parse(delta).append).toBe(" 第二页 [p.2]");
    expect(delta).not.toContain(run.question);
    expect(delta).not.toContain(run.answer);
    expect(delta.length).toBeLessThan((await before.text()).length / 10);
  });

  it.each([
    { answer: "从头开始改写的文字" },
    { answer: "回答" },
    { status: "completed" as const },
    { status: "cancelled" as const },
    { id: "run-b", answer: run.answer + "more" },
    { permissions: [{ toolUseId: "tool", toolName: "create_note", args: {} }] },
  ])("falls back to the full authoritative snapshot on %o", async (changes) => {
    const next = { ...run, ...changes };
    expect(await runProgressResponse(next, tag).json()).toEqual({ run: next });
  });
});

describe("progress under a slow or intermittent network", () => {
  const receive = vi.fn();
  const warn = vi.fn();
  const fetchMock = vi.fn<typeof fetch>();
  let stop: (() => void) | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    receive.mockReset();
    warn.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal(
      "document",
      Object.assign(new EventTarget(), { hidden: false }),
    );
    vi.stubGlobal(
      "window",
      Object.assign(new EventTarget(), {
        location: new URL("https://test.invalid/workspace"),
      }),
    );
    bindWorkspaceSession("test-page");
  });
  afterEach(() => {
    stop?.();
    bindWorkspaceSession("");
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("rebuilds partial answers once, backs off on idle, and stops on completion", async () => {
    let current = run;
    fetchMock.mockImplementation(async (_, init) =>
      runProgressResponse(
        current,
        new Headers(init?.headers).get("if-none-match"),
      ),
    );
    stop = watchRun(run.id, receive, warn);
    await vi.advanceTimersByTimeAsync(250);
    current = { ...run, answer: run.answer + " 第二段" };
    await vi.advanceTimersByTimeAsync(650);
    expect(receive).toHaveBeenLastCalledWith(current);
    await vi.advanceTimersByTimeAsync(650 + 1000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(receive).toHaveBeenCalledTimes(2);
    current = { ...current, status: "completed" };
    await vi.advanceTimersByTimeAsync(10000);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(10);
    expect(receive).toHaveBeenLastCalledWith(current);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe("/api/research/runs/run-a?progress=1");
      expect(init?.method).toBe("GET");
      expect(init?.cache).toBe("no-store");
      expect(new Headers(init?.headers).get("X-Session-Tag")).toBe("test-page");
    }
  });

  it("drops a mismatched delta and fetches a fresh snapshot when online", async () => {
    fetchMock
      .mockResolvedValueOnce(runProgressResponse(run, null))
      .mockResolvedValueOnce(
        Response.json({ id: run.id, base: "wrong", append: "ignore" }),
      )
      .mockResolvedValueOnce(
        Response.json({ run: { ...run, status: "completed" } }),
      );
    stop = watchRun(run.id, receive, warn);
    await vi.advanceTimersByTimeAsync(1000);
    expect(receive).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining("恢复"));
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(10);
    expect(
      new Headers(fetchMock.mock.calls[2][1]?.headers).has("if-none-match"),
    ).toBe(false);
    expect(receive).toHaveBeenLastCalledWith({ ...run, status: "completed" });
    expect(warn).toHaveBeenLastCalledWith("");
  });

  it("times out a stalled GET, backs off, and cancels the retry on unmount", async () => {
    fetchMock.mockImplementation(
      (_, init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new Error("aborted")),
          );
        }),
    );
    stop = watchRun(run.id, receive, warn);
    await vi.advanceTimersByTimeAsync(5000);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(14000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    stop();
    expect(fetchMock.mock.calls[1][1]?.signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(30000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(receive).not.toHaveBeenCalled();
  });

  it.each([401, 403, 404, 410])(
    "stops on inaccessible task (%i)",
    async (status) => {
      fetchMock.mockResolvedValue(new Response(null, { status }));
      stop = watchRun(run.id, receive, warn);
      await vi.advanceTimersByTimeAsync(30000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(receive).not.toHaveBeenCalled();
    },
  );
});

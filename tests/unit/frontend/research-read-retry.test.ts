import { afterEach, expect, it, vi } from "vitest";
import { readWithRetry } from "@/components/research/account/read-retry";

afterEach(() => {
  vi.useRealTimers();
});
it.each([502, 503, 504, 0])("recovers once on %i", async (status) => {
  vi.useFakeTimers();
  const request = vi.fn().mockResolvedValue(new Response("ok"));
  if (status) request.mockResolvedValueOnce(new Response(null, { status }));
  else request.mockRejectedValueOnce(new TypeError("offline"));
  const pending = readWithRetry(request, "/api/research/papers/abc-1", {});
  await vi.runAllTimersAsync();
  expect((await pending).status).toBe(200);
  expect(request).toHaveBeenCalledTimes(2);
});
it.each([401, 403, 404, 429])("preserves %i without retry", async (status) => {
  const request = vi.fn().mockResolvedValue(new Response(null, { status }));
  expect(
    (await readWithRetry(request, "/api/research/account", {})).status,
  ).toBe(status);
  expect(request).toHaveBeenCalledTimes(1);
});
it("does not duplicate writes, non-whitelisted requests, or a server-requested pause", async () => {
  const request = vi
    .fn()
    .mockResolvedValue(new Response(null, { status: 503 }));
  await readWithRetry(request, "/api/research/account", { method: "POST" });
  await readWithRetry(request, "/api/research/runs", {});
  request.mockResolvedValueOnce(
    new Response(null, { status: 503, headers: { "Retry-After": "10" } }),
  );
  await readWithRetry(request, "/api/research", {});
  expect(request).toHaveBeenCalledTimes(3);
});
it("cancels a delayed retry when the user navigates away", async () => {
  vi.useFakeTimers();
  const request = vi.fn().mockRejectedValue(new TypeError("offline"));
  const abort = new AbortController();
  const pending = readWithRetry(request, "/api/research", {
    signal: abort.signal,
  });
  await vi.advanceTimersByTimeAsync(1);
  abort.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledTimes(1);
});

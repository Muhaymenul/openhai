import { describe, expect, it, vi } from "vitest";
import { ResearchPdfCache, readResearchRange } from "@/lib/pdf/research-source";

const src = "/api/research/papers/alpha/pdf";
const signal = new AbortController().signal;
const session = "tab-a";
const version = '"' + "1".repeat(64) + '"';

function head(length = 4, etag = version, range = true) {
  return vi.fn(
    async () =>
      new Response(null, {
        headers: {
          "content-length": String(length),
          "accept-ranges": range ? "bytes" : "none",
          etag,
        },
      }),
  );
}
function paper(length = 4) {
  return {
    getDownloadInfo: vi.fn(async () => ({ length })),
    getData: vi.fn(async () => new Uint8Array(length).fill(42)),
  };
}

describe("research PDF transfer", () => {
  it("pins lazy requests to the session and revision, without forcing the rest of a large PDF", async () => {
    const cache = new ResearchPdfCache();
    const length = 25 * 1024 * 1024;
    const request = head(length);
    const result = await cache.open(src, session, signal, request);
    expect(request).toHaveBeenCalledWith(src, {
      method: "HEAD",
      cache: "no-store",
      credentials: "same-origin",
      signal,
    });
    expect(result.input).toMatchObject({
      url: src,
      disableStream: true,
      disableAutoFetch: true,
      rangeChunkSize: 256 * 1024,
      httpHeaders: { "If-Match": version, "X-Session-Tag": session },
    });
    const pdf = paper(length);
    await result.remember?.(pdf);
    expect(pdf.getData).not.toHaveBeenCalled();
    expect(pdf.getDownloadInfo).not.toHaveBeenCalled();
  });

  it("streams small papers and falls back to streaming when ranges are unavailable", async () => {
    const cache = new ResearchPdfCache();
    for (const request of [head(), head(5000000, version, false)]) {
      const result = await cache.open(src, session, signal, request);
      expect(result.input).toMatchObject({
        url: src,
        disableStream: false,
        disableAutoFetch: false,
      });
    }
  });

  it("rechecks access on every reopen and never hands the only buffer to a worker", async () => {
    const cache = new ResearchPdfCache();
    const request = head();
    const open = () => cache.open(src, session, signal, request);
    await (await open()).remember?.(paper());
    const first = await open();
    expect(first.input.data).toEqual(new Uint8Array([42, 42, 42, 42]));
    first.input.data?.fill(0);
    expect((await open()).input.data?.[0]).toBe(42);
    expect(request).toHaveBeenCalledTimes(3);
    const denied = async () => new Response(null, { status: 401 });
    await expect(cache.open(src, session, signal, denied)).rejects.toThrow();
    expect((await cache.open(src, "tab-b", signal, head())).input.url).toBe(
      src,
    );
    expect(
      (await cache.open(src, session, signal, head(4, '"updated"'))).input.url,
    ).toBe(src);
  });

  it("never copies partial or cancelled downloads from the PDF worker", async () => {
    const cache = new ResearchPdfCache();
    const controller = new AbortController();
    const result = await cache.open(src, session, controller.signal, head());
    const partial = paper(2);
    await result.remember?.(partial);
    expect(partial.getData).not.toHaveBeenCalled();
    controller.abort();
    const complete = paper();
    await result.remember?.(complete);
    expect(complete.getData).not.toHaveBeenCalled();
    expect((await cache.open(src, session, signal, head())).input.url).toBe(
      src,
    );
  });

  it("bounds memory with byte-based least-recently-used eviction", async () => {
    const cache = new ResearchPdfCache(8);
    const open = (key: string) => cache.open(key, session, signal, head());
    for (const key of ["a", "b"]) await (await open(key)).remember?.(paper());
    expect((await open("a")).input.data).toBeDefined();
    await (await open("c")).remember?.(paper());
    expect((await open("b")).input.url).toBe("b");
    expect((await open("a")).input.data).toBeDefined();
  });
});

it("uses the server size when HTTP/2 omits Content-Length", async () => {
  const cache = new ResearchPdfCache();
  const res = await cache.open(
    src,
    session,
    signal,
    async () =>
      new Response(null, {
        headers: {
          "X-OpenHai-PDF-Size": "4000000",
          "Accept-Ranges": "bytes",
          etag: version,
        },
      }),
  );
  expect(res.rangeLength).toBe(4000000);
  expect(res.input.disableAutoFetch).toBe(true);
});

it("only passes the requested bytes of the expected PDF version to the worker", async () => {
  const reply = (etag: string, range: string) =>
    new Response(new Uint8Array([10, 11]), {
      status: 206,
      headers: { "Content-Range": range, etag },
    });
  const fetcher = vi.fn(async () => reply(version, "bytes 4-5/9"));
  expect(
    await readResearchRange(fetcher, src, version, 9, 4, 6, signal),
  ).toEqual(new Uint8Array([10, 11]));
  expect(fetcher).toHaveBeenCalledWith(
    src,
    expect.objectContaining({
      headers: { "If-Match": version, Range: "bytes=4-5" },
    }),
  );
  for (const request of [
    async () => reply('"old"', "bytes 4-5/9"),
    async () => reply(version, "bytes 1-2/9"),
    async () => new Response(null, { status: 412 }),
  ])
    await expect(
      readResearchRange(request, src, version, 9, 4, 6, signal),
    ).rejects.toThrow();
});

import { normalizeEtag } from "./etag";

const MiB = 1024 * 1024;
const RANGE_THRESHOLD = 2 * MiB;
const CACHE_LIMIT = 12 * MiB;

// Only complete downloads enter this per-tab LRU. Never persist a private
// paper to CacheStorage or IndexedDB, or read one before server authorization.
export class ResearchPdfCache {
  private readonly entries = new Map<
    string,
    { etag: string; data: Uint8Array }
  >();
  private bytes = 0;

  constructor(private readonly limit = CACHE_LIMIT) {}

  private remove(key: string) {
    const item = this.entries.get(key);
    if (item) this.bytes -= item.data.byteLength;
    this.entries.delete(key);
  }

  async open(
    src: string,
    session: string,
    signal: AbortSignal,
    request: (url: string, init: RequestInit) => Promise<Response>,
  ) {
    // The research route supports HEAD without the WebDAV recent-write
    // guard. Do not trust a local copy after session expiry or revocation.
    const response = await request(src, {
      method: "HEAD",
      cache: "no-store",
      credentials: "same-origin",
      signal,
    });
    signal.throwIfAborted();
    if (!response.ok) throw new Error("无法读取论文，请检查网络或登录状态。");
    const etag = normalizeEtag(response.headers.get("etag"));
    if (!etag) throw new Error("论文缺少保存版本，请重新打开。");
    const size = Number(
      response.headers.get("x-openhai-pdf-size") ??
        response.headers.get("content-length"),
    );
    const key = session + ":" + src;
    const item = this.entries.get(key);
    this.remove(key);
    if (session && item && item.etag === etag && item.data.length === size) {
      this.entries.set(key, item);
      this.bytes += size;
      // PDF.js transfers ownership of data buffers to its worker.
      return { etag, input: { data: item.data.slice() } };
    }

    const lazy =
      size > RANGE_THRESHOLD &&
      response.headers.get("accept-ranges") === "bytes";
    const input = {
      url: src,
      withCredentials: true,
      httpHeaders: {
        "If-Match": etag,
        ...(session ? { "X-Session-Tag": session } : {}),
      },
      rangeChunkSize: 256 * 1024,
      disableAutoFetch: lazy,
      disableStream: lazy,
    };
    const remember = async (document: {
      getDownloadInfo(): Promise<{ length: number }>;
      getData(): Promise<Uint8Array>;
    }) => {
      if (!session || !(size > 0 && size <= this.limit)) return;
      // Waiting here does not request any missing ranges. In particular,
      // opening only page 1 of a book must not start a full download.
      const { length } = await document.getDownloadInfo();
      if (signal.aborted || length !== size) return;
      const data = await document.getData();
      if (signal.aborted || data.length !== size) return;
      this.remove(key);
      this.entries.set(key, { etag, data });
      this.bytes += size;
      while (this.bytes > this.limit || this.entries.size > 8) {
        const oldest = this.entries.keys().next().value;
        if (oldest === undefined) break;
        this.remove(oldest);
      }
    };
    return { etag, input, remember, rangeLength: lazy ? size : 0 };
  }
}

export const researchPdfs = new ResearchPdfCache();

// Retrieve a single authorized range. Never combine bytes from two revisions.
export async function readResearchRange(
  request: (url: string, init: RequestInit) => Promise<Response>,
  url: string,
  etag: string,
  size: number,
  begin: number,
  end: number,
  signal: AbortSignal,
) {
  if (begin < 0 || begin >= end || end > size)
    throw new RangeError("Invalid PDF range");
  const init: RequestInit = {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
    headers: { Range: `bytes=${begin}-${end - 1}`, "If-Match": etag },
  };
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      const response = await request(url, init);
      if (
        [502, 503, 504].includes(response.status) &&
        !response.headers.has("Retry-After")
      )
        throw new TypeError("PDF connection lost");
      if (
        response.status !== 206 ||
        normalizeEtag(response.headers.get("etag")) !== etag ||
        response.headers.get("content-range") !==
          `bytes ${begin}-${end - 1}/${size}`
      )
        throw new Error("Unexpected PDF response");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length !== end - begin)
        throw new TypeError("Incomplete PDF range");
      return bytes;
    } catch (error) {
      if (attempt || signal.aborted || !(error instanceof TypeError))
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 450));
    }
  }
}

type Request = (url: string, init: RequestInit) => Promise<Response>;

// Only reads on the route into the workspace are eligible. Keep the original
// abort signal and never replay mutations, model calls, or rejected sessions.
export async function readWithRetry(
  request: Request,
  url: string,
  init: RequestInit,
) {
  if (
    (init.method ?? "GET") !== "GET" ||
    init.body != null ||
    !/^\/api\/research(?:\/account|\/papers\/[\w-]+)?$/.test(url)
  )
    return request(url, init);

  const { signal } = init;
  signal?.throwIfAborted();
  try {
    const first = await request(url, init);
    if (
      ![502, 503, 504].includes(first.status) ||
      first.headers.has("Retry-After")
    )
      return first;
    await first.body?.cancel().catch(() => {});
  } catch (error) {
    if (!(error instanceof TypeError) || signal?.aborted) throw error;
  }

  signal?.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(
      () => {
        signal?.removeEventListener("abort", cancel);
        resolve();
      },
      350 + Math.random() * 300,
    );
    signal?.addEventListener("abort", cancel, { once: true });
  });
  signal?.throwIfAborted();
  return request(url, init);
}

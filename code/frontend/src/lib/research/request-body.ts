import { ResearchError } from "./store";

/** Enforce the route budget on the bytes received, including chunked requests. */
export async function readResearchJson(
  request: Request,
  maxBytes = 2 * 1024 * 1024,
): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > maxBytes)
    throw new ResearchError("请求正文过大", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new ResearchError("请求必须包含有效 JSON");

  let size = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let value = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) throw new ResearchError("请求正文过大", 413);
      value += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(value + decoder.decode()) as unknown;
  } catch (error) {
    if (error instanceof ResearchError) throw error;
    throw new ResearchError("请求必须包含有效 JSON");
  } finally {
    // Do not block the response waiting for a tee'd request stream to drain.
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}


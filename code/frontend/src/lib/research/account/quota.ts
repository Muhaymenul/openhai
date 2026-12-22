import fs from "node:fs/promises";
import path from "node:path";
import { papersRoot } from "../../data-dir";
import { withFilesystemLock } from "../../filesystem-lock";
import { MAX_PDF_BYTES } from "../../pdf-limits";
import { postgresEnabled } from "../postgres/client";
import { getSettings, isOpenTest } from "./identity";
import { accountScope, runAs } from "./scope";

const MB = 1024 * 1024;
type Limits = { maxPdfMB: number; quotaMB: number };
const localLimits = { maxPdfMB: MAX_PDF_BYTES / MB, quotaMB: Infinity };

export class PdfQuotaError extends Error {}

export async function pdfLimits(): Promise<Limits> {
  if (!isOpenTest() && (!postgresEnabled() || !accountScope()))
    return localLimits;
  const policy = await getSettings();
  return isOpenTest() || policy.adminReady ? policy : localLimits;
}

export function checkPdfSize(size: number, limits: Limits) {
  if (size > limits.maxPdfMB * MB)
    throw new PdfQuotaError(`单篇 PDF 不能超过 ${limits.maxPdfMB} MB。`);
}

// Count streamed bytes, including requests without a Content-Length header.
// Multipart framing has a separate allowance. Always check the file itself.
export function boundedPdfBody(
  request: Request,
  limits: Limits,
  multipart = false,
) {
  const allowance = multipart ? 5 * MB : 0;
  checkPdfSize(
    Number(request.headers.get("content-length")) - allowance,
    limits,
  );
  let received = 0;
  const stream = request.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        checkPdfSize(received - allowance, limits);
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(stream, {
    headers: { "content-type": request.headers.get("content-type") ?? "" },
  });
}

function missing(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

// The papers tree contains the originals (including trash) and exercise PDFs.
// Read metadata only. A fresh account may not have a papers directory yet.
export async function accountUsage(
  id: string,
): Promise<{ bytes: number; papers: number }> {
  const root = runAs({ id, model: null }, papersRoot);
  const usage = { bytes: 0, papers: 0 };
  async function visit(folder: string) {
    const entries = await fs
      .readdir(folder, { withFileTypes: true })
      .catch((error: unknown) => {
        if (missing(error)) return [];
        throw error;
      });
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) await visit(file);
      else if (entry.isFile() && /\.pdf$/i.test(entry.name)) {
        const stat = await fs.lstat(file).catch((error: unknown) => {
          if (missing(error)) return null;
          throw error;
        });
        if (!stat?.isFile()) continue;
        usage.bytes += stat.size;
        if (!/\.exercises\.pdf$/i.test(entry.name)) usage.papers++;
      }
    }
  }
  await visit(root);
  return usage;
}

// Hold one per-account lease from measurement to atomic publication, so
// simultaneous writes to different papers cannot consume the same space.
export async function writeWithPdfQuota<T>(
  limits: Limits,
  growth: number,
  write: () => Promise<T>,
): Promise<T> {
  if (growth <= 0 || limits.quotaMB === Infinity) return write();
  const account = accountScope();
  if (!account) throw new Error("需要先登录个人工作区");
  return withFilesystemLock("pdf-quota", account.id, 30_000, async () => {
    const { bytes } = await accountUsage(account.id);
    if (bytes + growth > limits.quotaMB * MB)
      throw new PdfQuotaError(
        `个人 PDF 空间上限为 ${limits.quotaMB} MB。请彻底删除回收站中不再需要的文献后重试。`,
      );
    return write();
  });
}

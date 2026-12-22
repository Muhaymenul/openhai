import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeIndex } from "@/lib/library/index-db";
import { exercisesPdfPath } from "@/lib/library/papers";
import { replacePdf, rewritePdf } from "@/lib/library/pdf/file";
import {
  accountUsage,
  pdfLimits,
  PdfQuotaError,
} from "@/lib/research/account/quota";
import { runAs } from "@/lib/research/account/scope";
import { handleResearchRequest } from "@/lib/research/api";
import { trashResearchPaper } from "@/lib/research/paper-lifecycle";
import { purgeResearchPaper } from "@/lib/research/paper-purge";
import { importPaper, paperPdfPath, readWorkspace } from "@/lib/research/store";

vi.mock("@/lib/research/account/identity", () => ({
  isOpenTest: () => process.env.OPENHAI_ACCESS === "public-test",
  getSettings: async () => ({ quotaMB: 1, maxPdfMB: 1, adminReady: true }),
}));
vi.mock("@/lib/agent/registry", () => ({
  getResearchProvider: () => ({ purge: async () => ({ run_ids: [] }) }),
}));
vi.mock("@/lib/capture/analyze", () => ({
  extractPdfText: async () => "A test paper",
}));

const MB = 1024 * 1024;
const student = { id: "a".repeat(32), model: null };
const other = { id: "b".repeat(32), model: null };
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "research-quota-"));
  vi.stubEnv("PAPERNOOK_DATA_DIR", root);
  vi.stubEnv("RESEARCH_DATA_DIR", path.join(root, "research"));
  vi.stubEnv("RESEARCH_EXAMPLES_DIR", root);
  vi.stubEnv("OPENHAI_ACCESS", "public-test");
});
afterEach(() => {
  closeIndex();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

function request(segments: string[], init: RequestInit) {
  return handleResearchRequest(
    new Request("http://localhost/api/research/" + segments.join("/"), init),
    segments,
  );
}

// Storage tests pass the already parsed pages and vary the exact byte count.
function fixture(size: number, name = "paper") {
  const bytes = Buffer.alloc(size, 32);
  bytes.write("%PDF-1.7\n% " + name);
  bytes.write("\n%%EOF", size - 6);
  return {
    bytes,
    filename: name + ".pdf",
    pages: [{ page: 1, width: 600, height: 800, text: name }],
    contentRevision: name,
  };
}

it("uses each student's saved topic only for new imports without an explicit topic", async () => {
  const first = fixture(128, "first");
  await runAs(student, async () => {
    const settings = (await readWorkspace()).settings;
    const patchTopic = (version: number, defaultTopic: string) =>
      request(["settings"], {
        method: "PATCH",
        body: JSON.stringify({ version, defaultTopic }),
      });
    expect((await patchTopic(settings.version, "课堂反馈")).status).toBe(200);
    expect((await importPaper(first)).topic).toBe("课堂反馈");
    expect(
      (await importPaper({ ...fixture(128, "custom"), topic: "单独指定" }))
        .topic,
    ).toBe("单独指定");
    expect((await patchTopic(settings.version + 1, "教育研究")).status).toBe(
      200,
    );
    expect((await importPaper(fixture(128, "default"))).topic).toBe("教育研究");
    expect((await importPaper(first)).topic).toBe("课堂反馈");
  });
  await runAs(other, async () => {
    expect((await importPaper(first)).topic).toBe("教育研究");
  });
});

it("counts attachments and trash for their owner, releasing space on permanent deletion", async () => {
  await runAs(student, async () => {
    const input = fixture(MB - 16);
    const paper = await importPaper(input);
    fs.writeFileSync(
      exercisesPdfPath(paper.library.topic, paper.library.slug),
      Buffer.alloc(16),
    );
    expect((await importPaper(input)).id).toBe(paper.id);
    const trashed = await trashResearchPaper(paper.id, paper.version);
    expect(await accountUsage(student.id)).toEqual({ bytes: MB, papers: 1 });
    expect(await accountUsage(other.id)).toEqual({ bytes: 0, papers: 0 });
    await expect(importPaper(fixture(256, "another"))).rejects.toThrow(
      PdfQuotaError,
    );
    await purgeResearchPaper(trashed.id, trashed.version);
    expect(await accountUsage(student.id)).toEqual({ bytes: 0, papers: 0 });
    await importPaper(fixture(MB));
  });
  await runAs(other, () => importPaper(fixture(MB)));
  expect(await accountUsage(other.id)).toEqual({ bytes: MB, papers: 1 });
});

it("charges only growth on concurrent replacements and keeps rejected edits intact", async () => {
  await runAs(student, async () => {
    const a = await importPaper(fixture(MB / 4, "one"));
    const b = await importPaper(fixture(MB / 4, "two"));
    const changes = await Promise.allSettled(
      [a, b].map((paper) =>
        replacePdf(
          paper.library.topic,
          paper.library.slug,
          paper.pdfEtag,
          fixture((3 * MB) / 4).bytes,
        ),
      ),
    );
    expect(changes.filter((v) => v.status === "fulfilled")).toHaveLength(1);
    const failed = changes.findIndex((v) => v.status === "rejected");
    expect(changes[failed]).toMatchObject({
      reason: expect.any(PdfQuotaError),
    });
    const paper = [a, b][failed];
    const { topic, slug } = paper.library;
    await expect(
      rewritePdf(
        topic,
        slug,
        async () => fixture(MB / 4 + 1).bytes,
        paper.pdfEtag,
      ),
    ).rejects.toThrow(PdfQuotaError);
    expect(fs.statSync(paperPdfPath(paper)).size).toBe(MB / 4);
    expect(await accountUsage(student.id)).toEqual({ bytes: MB, papers: 2 });
    await replacePdf(topic, slug, paper.pdfEtag, fixture(256).bytes);
    expect((await accountUsage(student.id)).bytes).toBe((3 * MB) / 4 + 256);
  });
});

it("rejects oversized form files, example imports and streamed replacements before parsing", async () => {
  await runAs(student, async () => {
    const bytes = new Uint8Array(MB + 1);
    const form = new FormData();
    form.set("file", new Blob([bytes]), "large.pdf");
    expect(
      (await request(["papers"], { method: "POST", body: form })).status,
    ).toBe(413);
    fs.writeFileSync(path.join(root, "sample.pdf"), bytes);
    expect(
      (await request(["examples", "import"], { method: "POST" })).status,
    ).toBe(413);
    expect((await readWorkspace()).papers).toHaveLength(0);
    const paper = await importPaper(fixture(128));
    const replacement = await request(["papers", paper.id, "pdf"], {
      method: "PUT",
      headers: { "Content-Type": "application/pdf", "If-Match": paper.pdfEtag },
      body: bytes,
    });
    expect(replacement.status).toBe(413);
    expect((await accountUsage(student.id)).bytes).toBe(128);
  });
});

it("accepts a real multipart PDF under the limit and preserves the local 100 MB ceiling", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const bytes = new Uint8Array(await pdf.save());
  const form = new FormData();
  form.set("file", new Blob([bytes]), "small.pdf");
  const response = await runAs(student, () =>
    request(["papers"], { method: "POST", body: form }),
  );
  expect(response.status).toBe(201);
  expect(await accountUsage(student.id)).toEqual({
    bytes: bytes.length,
    papers: 1,
  });
  vi.stubEnv("OPENHAI_ACCESS", "");
  expect(await pdfLimits()).toEqual({ maxPdfMB: 100, quotaMB: Infinity });
});

import fs from "node:fs";
import { runAs } from "@/lib/research/account/scope";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeIndex } from "@/lib/library/index-db";
import {
  digest,
  importPaper,
  paperById,
  researchContext,
} from "@/lib/research/store";
import {
  getResearchHistory,
  startResearchRun,
} from "@/lib/research/paperflow-client";
import { deleteReaderHistory } from "@/lib/research/discussion/delete-history";
import { handleResearchRequest } from "@/lib/research/api";
import { purgeMarker } from "@/lib/research/purge-markers";

const provider = vi.hoisted(() => ({
  deleteDiscussions: vi.fn(),
  start: vi.fn(),
}));
vi.mock("@/lib/agent/registry", () => ({
  getResearchProvider: () => provider,
}));
let directory: string;
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "discussion-qa-"));
  vi.stubEnv("PAPERNOOK_DATA_DIR", directory);
  vi.stubEnv("RESEARCH_DATA_DIR", path.join(directory, "research"));
  vi.stubEnv("NODE_ENV", "test");
  provider.deleteDiscussions.mockReset();
  provider.start.mockReset();
});
afterEach(() => {
  closeIndex();
  vi.unstubAllEnvs();
  fs.rmSync(directory, { recursive: true, force: true });
});

async function sample() {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("Classroom feedback");
  const pages = [{ page: 1, text: "Classroom feedback" }];
  return importPaper({
    title: "Classroom feedback",
    bytes: await pdf.save(),
    filename: "feedback.pdf",
    pages,
    contentRevision: digest(pages),
  });
}
function put(
  paperId: string,
  id: string,
  question: string,
  mode = "ask",
  status = "completed",
) {
  const dir = path.join(directory, "research", "runs");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, id + ".json"),
    JSON.stringify({
      paperId,
      id,
      question,
      mode,
      status,
      createdAt: new Date().toISOString(),
      answer: "test",
    }),
  );
}
it("removes the selected reader turn only, then clears only the paper's reader history", async () => {
  const { id } = await sample();
  put(id, "q1", "one");
  put(id, "q2", "two");
  put(id, "cmp", "[文献对照] test");
  put(id, "g", "graph", "graph");
  put("unrelated", "elsewhere", "test");
  await expect(deleteReaderHistory(id, "elsewhere")).rejects.toMatchObject({
    status: 404,
  });
  expect(provider.deleteDiscussions).not.toHaveBeenCalled();
  provider.deleteDiscussions.mockImplementation(async (input) => ({
    ok: true,
    run_ids: input.run_ids,
  }));
  expect(await deleteReaderHistory(id, "q1")).toEqual({ deletedIds: ["q1"] });
  expect(fs.existsSync(purgeMarker("runs", "q1"))).toBe(true);
  expect(await deleteReaderHistory(id)).toEqual({ deletedIds: ["q2"] });
  expect(
    (await getResearchHistory(undefined, false)).map((r) => r.id).sort(),
  ).toEqual(["cmp", "elsewhere", "g"]);
  expect((await paperById(id)).id).toBe(id);
});
it("retains visible records if deletion fails, never broadens invalid requests to clear", async () => {
  const { id } = await sample();
  put(id, "q1", "one");
  const request = new Request("http://localhost/api/research/runs", {
    method: "DELETE",
    body: JSON.stringify({ paperId: id, runID: "q1" }),
  });
  expect((await handleResearchRequest(request, ["runs"])).status).toBe(400);
  expect(provider.deleteDiscussions).not.toHaveBeenCalled();
  provider.deleteDiscussions.mockResolvedValue({ ok: true, run_ids: [] });
  await expect(deleteReaderHistory(id)).rejects.toMatchObject({ status: 503 });
  expect(await getResearchHistory(id, false)).toHaveLength(1);
  put(id, "q2", "two", "ask", "running");
  await expect(deleteReaderHistory(id)).rejects.toMatchObject({ status: 409 });
});
it("enforces privacy before contacting the model or writing an answer", async () => {
  const { id } = await sample();
  const context = await researchContext(id);
  await expect(
    startResearchRun({
      paperId: id,
      mode: "ask",
      question: "联系方式 13800000000",
      context,
    }),
  ).rejects.toMatchObject({ status: 422 });
  expect(provider.start).not.toHaveBeenCalled();
  expect(await getResearchHistory(id, false)).toEqual([]);
});

it("distinguishes an unconfigured student account from network outages", async () => {
  const { id } = await sample();
  const context = await researchContext(id);
  await expect(
    runAs({ id: "a".repeat(32), model: null }, () =>
      startResearchRun({
        paperId: id,
        mode: "ask",
        question: "课堂反馈的用途？",
        context,
      }),
    ),
  ).rejects.toMatchObject({
    status: 422,
    message: expect.stringContaining("尚未设置个人模型"),
  });
  expect(provider.start).not.toHaveBeenCalled();
});

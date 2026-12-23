import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResearchBackendRun } from "@/lib/agent/research-provider";
import type { ResearchPaper, StartResearchRunInput } from "@/lib/research/types";
import { answerSources } from "@/components/research/reader-context";
import { checkAnswerCitations } from "@/lib/research/answer-citations";
import { getResearchRun, startResearchRun } from "@/lib/research/paperflow-client";

const provider = vi.hoisted(() => ({
  start: vi.fn<() => Promise<ResearchBackendRun>>(),
  status: vi.fn<() => Promise<ResearchBackendRun>>(),
}));
vi.mock("@/lib/agent/registry", () => ({
  getResearchProvider: () => provider,
}));

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "answer-citations-"));
  vi.stubEnv("PAPERNOOK_DATA_DIR", root);
  vi.stubEnv("RESEARCH_DATA_DIR", path.join(root, "research"));
  vi.stubEnv("NODE_ENV", "test");
  vi.stubGlobal("fetch", () => {
    throw new Error("Citation tests must not contact a model");
  });
  provider.start.mockReset();
  provider.status.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

function paper(id: string): ResearchPaper {
  return {
    id,
    title: id,
    filename: id + ".pdf",
    authors: "",
    year: "2026",
    topic: "学习",
    tags: [],
    readStatus: "reading",
    pageCount: 8,
    textStatus: "ready",
    contentRevision: id + "-text",
    pdfEtag: '"test"',
    version: 1,
    lastReadPage: 1,
    createdAt: "2026-12-01",
    updatedAt: "2026-12-01",
    library: { topic: "papers", slug: id },
  };
}

function request(): StartResearchRunInput {
  return {
    mode: "ask",
    question: "比较两篇论文的结论。",
    paperId: "primary",
    sourcePaperIds: ["primary", "related"],
    answerStyle: "grounded",
    context: {
      paper: paper("primary"),
      pages: [
        { page: 1, text: "本文的研究问题。" },
        { page: 2, text: "本文的研究方法。" },
      ],
      notes: [],
      knowledge: [],
      related: [
        {
          paper: paper("related"),
          pages: [{ page: 5, text: "另一篇的研究方法。" }],
          notes: [],
        },
      ],
    },
  };
}

function response(output: string, changes: Partial<ResearchBackendRun> = {}) {
  return {
    run_id: "run",
    session_id: "session",
    document_id: "primary",
    mode: "ask",
    status: "completed",
    output,
    ...changes,
  };
}

describe("answer page and document boundaries", () => {
  const primaryOnly = {
    paperId: "primary",
    answerPageScope: [{ paperId: "primary", pages: [1, 2, 10, 14] }],
  };

  it("recognizes English page lists and checks each page against the single document", () => {
    for (const text of ["pages 10 and 14", "Pages 10, 14", "pp. 10 & 14"]) {
      const checked = checkAnswerCitations(text, primaryOnly);
      expect(checked).toContain("[p.10]");
      expect(checked).toContain("[p.14]");
      expect(checkAnswerCitations(checked, primaryOnly)).toBe(checked);
    }
    expect(checkAnswerCitations("See page 2.", primaryOnly)).toBe("See page [p.2].");
    expect(checkAnswerCitations("pages 10, 99, and 14", primaryOnly))
      .toBe("pages [p.10], （页码 99 未在本次材料中定位，请核对原文）, and [p.14]");
  });
  it("leaves years, prose, links, code, ranges and ambiguous sources intact", () => {
    const text = "In 2026, 10 and 14 cases. page 2025, page 1.2, pages 1–5. " +
      "[pages 10 and 14](https://example.org/) \x60page 2\x60\n\x60\x60\x60\npage 14\n\x60\x60\x60";
    expect(checkAnswerCitations(text, primaryOnly)).toBe(text);
    const list = "pages 10 and 14";
    expect(checkAnswerCitations(list, { paperId: "primary" })).toBe(list);
    expect(checkAnswerCitations(list, {
      ...primaryOnly,
      answerPageScope: [...primaryOnly.answerPageScope, { paperId: "related", pages: [1] }],
    })).toBe(list);
  });
  it("retains links in completed English answers", async () => {
    const input = request();
    input.sourcePaperIds = ["primary"];
    input.question = "Summarize this article.";
    provider.start.mockResolvedValue(response("See pages 1 and 2."));
    const run = await startResearchRun(input);
    expect(answerSources(run, input.context.paper).map((s) => s.page)).toEqual([1, 2]);
  });

  it("keeps the same scope through streaming, refresh and note extraction", async () => {
    const input = request();
    const answer = [
      "本文见[p.1]。另见[他文第5页](https://workspace?paper=related&amp;page=5)。",
      "[p.2](/workspace?paperId=unselected&page=2)",
      "[第2页](/workspace?paperId=related&page=2)",
      "错误页码 [p.0] (p.99) 第 3 页。",
    ].join("\n");
    provider.start.mockResolvedValue(response(answer, { status: "running" }));
    provider.status.mockResolvedValue(response(answer));
    const first = await startResearchRun(input);
    const done = await getResearchRun(first.id);
    expect(first.status).toBe("running");
    expect(done.status).toBe("completed");
    expect(done.answer).toBe(first.answer);
    expect(done.answer).toContain("错误页码");
    expect(done.answer).not.toMatch(/unselected|page=2|\[p\.0\]|\(p\.99\)|第 3 页/);
    expect(done.answer.match(/请核对原文/g)).toHaveLength(5);
    expect(
      answerSources(done, input.context.paper).map((source) => [
        source.paperId,
        source.page,
      ]),
    ).toEqual([
      ["related", 5],
      ["primary", 1],
    ]);
    expect((await getResearchRun(done.id)).answer).toBe(done.answer);
    expect(provider.status).toHaveBeenCalledTimes(1);
  });

  it("does not infer provided pages from numbers in a PDF or the total page count", async () => {
    const input = request();
    input.context.pages[0].text = "内文自带 [p.4]" + "甲".repeat(100000);
    provider.start.mockResolvedValue(response("[p.1][p.2][p.4]"));
    const run = await startResearchRun(input);
    expect(run.contextSummary?.pages).toEqual([1]);
    expect(run.answer.match(/请核对原文/g)).toHaveLength(2);
    expect(answerSources(run, input.context.paper).map((s) => s.page)).toEqual([1]);
  });

  it("recognizes pages available to retrieval, excluding unselected papers", async () => {
    const input = request();
    input.answerStyle = "discussion";
    input.context.sourceDocuments = ["related", "unselected"].map((id) => ({
      document_id: id,
      title: id,
      pages: [{ page: 7, text: "可由工具查询的原文。" }],
    }));
    const valid = "[相关方法](/workspace?paperId=related&page=7)";
    provider.start.mockResolvedValue(response(
      valid + " 另见[错误文献](/workspace?paperId=unselected&page=7)",
    ));
    const run = await startResearchRun(input);
    expect(run.answer).toContain(valid);
    expect(run.answer).not.toContain("unselected");
    expect(run.answer).toContain("请核对原文");
  });

  it("does not let prompt text select the comparison validator", async () => {
    provider.start.mockResolvedValue(response("[p.999]"));
    const run = await startResearchRun({
      ...request(),
      question: "[文献对照] 请解释概念",
    });
    expect(run.answer).toContain("请核对原文");
    expect(run.answer).not.toContain("[p.999]");
  });

  it("preserves general discussion, external references and old snapshots", async () => {
    const general = "这是一种类比。可参照[外部第7页](https://example.org?page=7)。";
    provider.start.mockResolvedValue(response(general));
    const run = await startResearchRun({ ...request(), answerStyle: "discussion" });
    expect(run.answer).toBe(general);
    expect(answerSources(run, request().context.paper)).toEqual([]);
    expect(checkAnswerCitations("[p.7]", { paperId: "primary" })).toBe("[p.7]");
  });

  it.each([
    { document_id: "other" },
    { run_id: "other" },
    { mode: "graph" },
  ])("stops a mismatched response before displaying it %o", async (mismatch) => {
    provider.start.mockResolvedValue(response("", { status: "queued" }));
    provider.status.mockResolvedValue(response("不属于本次的内容", mismatch));
    const pending = await startResearchRun(request());
    const run = await getResearchRun(pending.id);
    expect(run.status).toBe("failed");
    expect(run.answer).toBe("");
    expect(run.error).toContain("来源");
  });
});

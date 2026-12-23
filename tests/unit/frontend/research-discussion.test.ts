import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importPaper, mutateWorkspace } from "@/lib/research/store";
import { pickReferenceConcepts } from "@/lib/research/discussion/concepts";
import { effectiveAnswerStyle } from "@/lib/research/discussion/context";
import { boundedSourceDocuments } from "@/lib/research/discussion/source-pool";
import { RESEARCH_REPLY_STYLE } from "@/lib/research/reply-style";
import {
  buildResearchContext,
  canReuseResearchSession,
  researchContextScope,
  requestedPaperPages,
} from "@/lib/research/context-scope";
import {
  startResearchRun,
  getResearchRun,
} from "@/lib/research/paperflow-client";
import type { ResearchBackendRun } from "@/lib/agent/research-provider";
import type {
  KnowledgeEntry,
  ResearchPaper,
  ResearchRun,
  StartResearchRunInput,
} from "@/lib/research/types";

const boundary = vi.hoisted(() => ({
  start:
    vi.fn<(params: Record<string, unknown>) => Promise<ResearchBackendRun>>(),
  status: vi.fn<(id: string) => Promise<ResearchBackendRun>>(),
  sequence: 0,
}));
vi.mock("@/lib/agent/registry", () => ({
  getResearchProvider: () => ({
    start: boundary.start,
    status: boundary.status,
  }),
}));
let directory: string;
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "discussion-"));
  vi.stubEnv("PAPERNOOK_DATA_DIR", directory);
  vi.stubEnv("RESEARCH_DATA_DIR", path.join(directory, "research"));
  vi.stubGlobal("fetch", () => {
    throw new Error("No network allowed in this test");
  });
  boundary.sequence = 0;
  boundary.start.mockReset();
  boundary.status.mockReset();
  boundary.start.mockImplementation(async (params) => ({
    run_id: "discussion-run-" + ++boundary.sequence,
    session_id:
      typeof params.session_id === "string"
        ? params.session_id
        : "discussion-session-" + boundary.sequence,
    document_id: String(params.document_id),
    mode: String(params.mode),
    status: "completed",
    card_review:
      params.mode === "card" || params.mode === "analyze"
        ? reviewResponse()
        : undefined,
    output:
      params.mode === "card" || params.mode === "analyze"
        ? JSON.stringify(validCard())
        : "A source-grounded explanation and some background knowledge.",
    created_at: new Date(
      Date.UTC(2026, 10, 1, 0, 0, boundary.sequence),
    ).toISOString(),
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fs.rmSync(directory, { recursive: true, force: true });
});
const now = "2026-11-01T00:00:00Z";
function paper(id: string): ResearchPaper {
  return {
    id,
    title: id,
    filename: id + ".pdf",
    authors: "",
    year: "2026",
    topic: "研究",
    tags: [],
    readStatus: "reading",
    pageCount: 60,
    textStatus: "ready",
    contentRevision: id + "-revision",
    pdfEtag: '"hash"',
    version: 1,
    lastReadPage: 1,
    createdAt: now,
    updatedAt: now,
    library: { topic: "research", slug: id },
  };
}
function concept(
  id: string,
  title: string,
  aliases: string[] = [],
): KnowledgeEntry {
  return {
    id,
    title,
    aliases,
    body: title + "的核心理论及具体实践例子",
    definition: title,
    category: "教育",
    sources: [],
    source: "preset",
    origin: "seed",
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
}
function input(): StartResearchRunInput {
  return {
    paperId: "paper-one",
    mode: "ask",
    question: "这个机制如何联系自我调节学习？",
    selection: {
      page: 53,
      text: "Learners monitor their progress.",
      contentRevision: "paper-one-revision",
    },
    sourcePaperIds: ["paper-one"],
    context: {
      paper: paper("paper-one"),
      pages: [
        { page: 1, text: "UNRELATED-FIRST-PAGE " + "x".repeat(130000) },
        {
          page: 53,
          text: "Learning context before. Learners monitor their progress. Reflection follows.",
        },
        {
          page: 54,
          text: "Self-regulated learning links monitoring to reflection.",
        },
      ],
      notes: [],
      knowledge: [
        concept("srl", "自我调节学习", ["self-regulated learning", "SRL"]),
        concept("fa", "形成性评价", ["feedback"]),
      ],
      related: [
        {
          paper: paper("other-paper"),
          pages: [{ page: 1, text: "UNSELECTED-OTHER-PAPER" }],
          notes: [],
        },
      ],
    },
  };
}
function previous(request: StartResearchRunInput): ResearchRun {
  return {
    id: "previous",
    paperId: request.paperId,
    mode: "ask",
    answerStyle: "discussion",
    status: "completed",
    question: "前一问",
    answer: "前一答",
    sessionId: "session-one",
    contentRevision: request.context.paper.contentRevision,
    contextScope: researchContextScope(request),
    createdAt: now,
    updatedAt: now,
  };
}

describe("free discussion with bounded evidence", () => {
  it.each(["ask", "analyze", "card", "concept", "graph"] as const)(
    "passes the requested direct writing style through the real %s provider boundary",
    async (mode) => {
      const request = { ...input(), mode };
      const created = await startResearchRun(request);
      const packet = boundary.start.mock.calls[0][0];
      expect(packet.document_context).toMatchObject(
        mode === "card" || mode === "analyze"
          ? { card_review: true, evidence_version: 3 }
          : {},
      );
      if (mode !== "card" && mode !== "analyze")
        expect(packet.document_context).not.toHaveProperty("card_review");
      expect(packet.prompt).toContain(RESEARCH_REPLY_STYLE);
      expect(String(packet.prompt).split(RESEARCH_REPLY_STYLE)).toHaveLength(2);
      expect(packet.prompt).toContain("与当前论证无关");
      expect(packet.prompt).toContain("准确保留真实不确定性和引文");
      expect(packet.prompt).not.toContain("不代表已读取全文");
      expect(created.answer).toContain(
        "A source-grounded explanation and some background knowledge.",
      );
      expect(created.status).toBe("completed");
    },
  );
  it("does not carry chosen discussion concepts into paper cards, analysis or graph requests", async () => {
    for (const mode of ["card", "analyze", "graph"] as const) {
      const request = {
        ...input(),
        mode,
        referenceConceptIds: ["srl"],
        question: "请结合知识库整理材料",
      };
      request.context.pages = request.context.pages.map((page) => ({
        ...page,
        text: page.text.slice(0, 300),
      }));
      const run = await startResearchRun(request);
      const packet = boundary.start.mock.calls.at(-1)![0];
      const context = JSON.parse(String(packet.context));
      expect(context.education_library).toEqual([]);
      expect(context.paper_pages).toContain("Learners monitor their progress.");
      expect(packet.answer_style).toBe("grounded");
      expect(run.referenceConceptIds).toEqual([]);
      expect(run.referenceConcepts).toEqual([]);
    }
  });
  it("bounds the tool-only pool and strips private page metadata while keeping a late selected page", () => {
    const documents = Array.from({ length: 4 }, (_, index) => ({
      document_id: index ? "related-" + index : "paper-one",
      title: "test",
      content_revision: "revision",
      pages: Array.from({ length: 2200 }, (_, page) => ({
        page: page + 1,
        text: "x".repeat(1000),
        width: 600,
        height: 800,
      })),
    }));
    const pool = boundedSourceDocuments(documents, "paper-one", 2100);
    expect(pool.truncated).toBe(true);
    expect(pool.documents[0].pages[0].page).toBe(2100);
    expect(
      pool.documents
        .flatMap((doc) => doc.pages)
        .reduce((sum, page) => sum + page.text.length, 0),
    ).toBeLessThanOrEqual(2000000);
    expect(Object.keys(pool.documents[0]).sort()).toEqual([
      "document_id",
      "pages",
      "title",
    ]);
    expect(Object.keys(pool.documents[0].pages[0]).sort()).toEqual([
      "page",
      "text",
    ]);
  });
  it("matches a relevant preset or explicit aliases but does not force generic feedback into education", () => {
    const library = input().context.knowledge;
    expect(
      pickReferenceConcepts(library, "请联系自我调节学习理解这段").map(
        (c) => c.id,
      ),
    ).toEqual(["srl"]);
    expect(
      pickReferenceConcepts(
        library,
        "How does self-regulated learning work?",
      ).map((c) => c.id),
    ).toEqual(["srl"]);
    expect(
      pickReferenceConcepts(library, "Explain the AI harness feedback loop."),
    ).toEqual([]);
    expect(pickReferenceConcepts(library, "SRL", [])).toEqual([]);
    expect(
      pickReferenceConcepts(library, "An unrelated topic", ["fa"]).map(
        (c) => c.id,
      ),
    ).toEqual(["fa"]);
  });
  it("starts from the real selected late page and relevant excerpts, not the first 100000 characters", () => {
    const request = input();
    const context = buildResearchContext(request);
    expect(context.answer_style).toBe("discussion");
    expect(context.provided_pages).toContain(53);
    expect(context.paper_pages).toContain("Learning context before.");
    expect(context.paper_pages).not.toContain("UNRELATED-FIRST-PAGE");
    expect(context.related_papers).toEqual([]);
    expect(context.education_library.map((entry) => entry.id)).toEqual(["srl"]);
    expect(JSON.stringify(context).length).toBeLessThan(12000);
  });
  it("retrieves a relevant later page for a whole-paper question without silently injecting unrelated sources", () => {
    const request = input();
    delete request.selection;
    request.question = "Explain monitoring and reflection";
    const context = buildResearchContext(request);
    expect(context.provided_pages).toContain(54);
    expect(context.paper_pages).not.toContain("UNRELATED-FIRST-PAGE");
    expect(JSON.stringify(context)).not.toContain("UNSELECTED-OTHER-PAPER");
  });
  it("keeps evidence tasks strict even if an old client requests discussion", () => {
    for (const mode of ["graph", "card", "analyze", "concept"] as const)
      expect(effectiveAnswerStyle({ ...input(), mode })).toBe("grounded");
    for (const task of ["notes", "quiz", "understanding"] as const)
      expect(
        effectiveAnswerStyle({
          ...input(),
          learning: { task, source: { kind: "selection" } },
        }),
      ).toBe("grounded");
    expect(effectiveAnswerStyle({ ...input(), answerStyle: "grounded" })).toBe(
      "grounded",
    );
  });
  it("isolates style, concept edits and body revisions while allowing same-passage follow-up after Explain", () => {
    const request = input();
    request.referenceConceptIds = ["srl"];
    const run = previous(request);
    const scope = researchContextScope(request);
    expect(JSON.parse(scope).policy).toBe("explicit-source-scope-v6");
    const explain = {
      ...request,
      learning: {
        task: "explain" as const,
        source: { kind: "selection" as const },
      },
      question: "解释选文",
    };
    expect(researchContextScope(explain)).toBe(scope);
    expect(
      canReuseResearchSession(
        { ...run, learning: explain.learning },
        request,
        scope,
      ),
    ).toBe(true);
    expect(researchContextScope({ ...request, question: "为什么？" })).toBe(
      scope,
    );
    expect(
      researchContextScope({ ...request, answerStyle: "grounded" }),
    ).not.toBe(scope);
    const changed = input();
    changed.referenceConceptIds = ["srl"];
    changed.context.knowledge[0].version++;
    expect(researchContextScope(changed)).not.toBe(scope);
    expect(
      canReuseResearchSession(
        { ...run, contextScope: scope.replace("v6", "v5") },
        request,
        scope,
      ),
    ).toBe(false);
  });
  it("injects compact current evidence into the first model prompt and persists actual style and concepts", async () => {
    const request = input();
    const created = await startResearchRun(request);
    const packet = boundary.start.mock.calls[0][0];
    expect(packet.answer_style).toBe("discussion");
    expect(packet.conversation_question).toBe(request.question);
    expect(packet.prompt).toContain("Learners monitor their progress.");
    expect(packet.prompt).toContain("自我调节学习");
    expect(String(packet.prompt)).not.toContain("只使用本次context");
    expect(String(packet.prompt)).not.toContain("UNRELATED-FIRST-PAGE");
    expect(String(packet.prompt).length).toBeLessThan(15000);
    expect(
      (packet.source_documents as { document_id: string }[]).map(
        (item) => item.document_id,
      ),
    ).toEqual(["paper-one"]);
    expect(await getResearchRun(created.id)).toMatchObject({
      answerStyle: "discussion",
      referenceConceptIds: ["srl"],
      referenceConcepts: [{ id: "srl", title: "自我调节学习", version: 1 }],
      contextSummary: { pages: [53, 54] },
    });
  });
  it("明确仅查指定页时会话隔离，工具和提示只含指定物理页", async () => {
    const req = {
      ...input(),
      selection: undefined,
      answerStyle: "grounded" as const,
      question: "请只查阅本论文 PDF 第10页和第14页，每页分别概括一句，标注 pages 10 and 14。",
    };
    req.context.pages.push(
      { page: 10, text: "十页证据。" },
      { page: 14, text: "十四页证据。" },
    );
    await startResearchRun({ ...req, question: "本文的研究方法是什么？" });
    const run = await startResearchRun(req);
    expect(run.contextSummary?.pages).toEqual([10, 14]);
    const payload = boundary.start.mock.calls[1][0];
    expect(payload.session_id).toBeUndefined();
    expect(payload.source_documents).toBeUndefined();
    for (const body of [payload.prompt, payload.context]) {
      expect(body).toContain("[p.10]");
      expect(body).toContain("[p.14]");
      expect(body).not.toContain("UNRELATED-FIRST-PAGE");
      expect(body).not.toContain("Learners monitor");
    }
    const single = await startResearchRun({ ...req, question: "仅依据第14页概括。" });
    expect(single.contextSummary?.pages).toEqual([14]);
    expect(boundary.start.mock.calls[2][0].session_id).toBeUndefined();
    const missing = await startResearchRun({ ...req, question: "只看第10、15页。" });
    expect(missing.answer).toContain("缺少可读的 PDF 页码（15）");
    expect(boundary.start).toHaveBeenCalledTimes(3);
  });
  it("不缩减选区、讨论、例子、范围或跨论文的上下文", () => {
    const req = {
      ...input(),
      answerStyle: "grounded" as const,
      question: "请只查第10页和第14页。",
    };
    expect(requestedPaperPages(req)).toBeUndefined();
    const one = { ...req, selection: undefined };
    for (const question of [
      "请只查第10页至第14页", "只看第10-14页", "例如只看第10页", "第10页上写了什么？",
      "只看第10页或第14页", "只看第10页，再结合全文说明。",
    ]) expect(requestedPaperPages({ ...one, question })).toBeUndefined();
    expect(requestedPaperPages({ ...one, mode: "card" })).toBeUndefined();
    expect(requestedPaperPages({ ...one, answerStyle: "discussion" })).toBeUndefined();
    expect(requestedPaperPages({ ...one, sourcePaperIds: ["paper-one", "other"] })).toBeUndefined();
  });
  it("在启动流式请求前核对具名数据，缺失时只保存本次材料不足的说明", async () => {
    const run = await startResearchRun({
      ...input(),
      answerStyle: "grounded",
      question: "本文所称的“远山课改项目”第三年的平均分是多少？请给出依据。",
    });
    expect(boundary.start).not.toHaveBeenCalled();
    expect(run.status).toBe("completed");
    expect(run.answer).toContain("未找到引号内的名称");
    expect(run.answer).not.toContain("UNRELATED");
    expect((await getResearchRun(run.id)).answer).toBe(run.answer);
    expect(boundary.status).not.toHaveBeenCalled();
  });
  it("名称在本篇、选区或明确选定的其他论文中时正常查询", async () => {
    const question = "文中提到的「远山课改项目」样本量是多少？";
    const request = { ...input(), question, answerStyle: "grounded" as const };
    request.context.related![0].pages[0].text = "远山课改项目";
    await startResearchRun(request);
    expect(boundary.start).not.toHaveBeenCalled();
    await startResearchRun({
      ...request,
      sourcePaperIds: ["paper-one", "other-paper"],
    });
    await startResearchRun({
      ...request,
      selection: { ...request.selection!, text: "远山课改项目的选区" },
    });
    request.context.pages[0].text = "远 山\n课改 项目";
    await startResearchRun(request);
    expect(boundary.start).toHaveBeenCalledTimes(3);
  });
  it("不拦截自由讨论、假设情景、普通概念和比较题", async () => {
    const question = "文中提到的“远山课改项目”样本量是多少？";
    await startResearchRun({ ...input(), question, answerStyle: "discussion" });
    for (const prompt of [
      "如果把本文的方法用于“远山课改项目”，样本量是多少？",
      "本文如何界定“远山课改项目”？",
      "论文中“学习成效”的平均值是多少？",
      "比较“远山课改项目”和“湖畔试点”的样本量，给出页码。",
    ]) {
      await startResearchRun({ ...input(), question: prompt, answerStyle: "grounded" });
    }
    expect(boundary.start).toHaveBeenCalledTimes(5);
  });
  it("continues a matching discussion and never crosses to source-only mode or a different selection", async () => {
    const request = input();
    request.referenceConceptIds = ["srl"];
    const created = await startResearchRun(request);
    await startResearchRun({ ...request, question: "为什么？" });
    expect(boundary.start.mock.calls[1][0].session_id).toBe(created.sessionId);
    await startResearchRun({ ...request, answerStyle: "grounded" });
    expect(boundary.start.mock.calls[2][0].session_id).toBeUndefined();
    expect(boundary.start.mock.calls[2][0].source_documents).toBeUndefined();
    expect(boundary.start.mock.calls[2][0].prompt).toContain(
      "只使用本次context",
    );
    await startResearchRun({
      ...request,
      selection: { ...request.selection!, page: 54 },
    });
    expect(boundary.start.mock.calls[3][0].session_id).toBeUndefined();
  });
});

function validCard() {
  return {
    title: "paper-one",
    sections: [
      {
        heading: "研究问题",
        summary: "A source-grounded explanation and some background knowledge.",
        page: 53,
        quote: "Learners monitor their progress.",
      },
      {
        heading: "主要结果",
        summary: "学习者对进度的监控与反思有关。",
        page: 54,
        quote: "Self-regulated learning links monitoring to reflection.",
      },
    ],
    questions: ["如何监控？", "如何反思？", "二者有何关系？"],
  };
}

function reviewResponse(verdict = "supported") {
  return {
    status: "completed",
    items: [
      { index: 2, verdict, reason: "核查引文的归属及范围。" },
      { index: 1, verdict: "supported", reason: "引文明确提及监控。" },
    ],
  };
}
describe("paper card evidence", () => {
  it("supplies all 23 pages on the first turn without a tool call and isolates the draft and references", async () => {
    const request = input();
    request.mode = "card";
    request.question = "RAG draft";
    request.context.paper.title = "共同富裕研究";
    request.context.paper.authors = "示例作者";
    request.context.pages = Array.from({ length: 23 }, (_, i) => ({
      page: i + 1,
      text:
        "关于共同富裕的第" + (i + 1) + "部分。" + "课堂研究材料".repeat(200),
    }));
    request.context.notes = [
      {
        confirmed: true,
        paperId: request.paperId,
        body: "RAG legacy note",
        sources: [{ paperId: "other-paper" }],
      } as never,
    ];
    request.context.memory = { items: [{ text: "RAG memory" }] } as never;
    const run = await startResearchRun(request);
    const packet = boundary.start.mock.calls[0][0];
    expect(packet.prompt).toContain(String(packet.context));
    expect(packet.prompt).toContain("共同富裕研究");
    expect(packet.prompt).toContain("示例作者");
    expect(packet.prompt).toContain("关于共同富裕的第23部分");
    expect(packet.prompt).not.toMatch(
      /RAG|other-paper|UNSELECTED|Learners monitor/,
    );
    expect(packet.session_id).toBeUndefined();
    expect(run.sourcePaperIds).toEqual([request.paperId]);
    expect(run.contextSummary?.pages).toHaveLength(23);
    expect(run.contextSummary?.truncated).toBe(false);
    // The default fixture returned a well-formed card with another title.
    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/题名/);
    expect(run.answer).toBe("");
  });
  it("renders verified quotes as Markdown with true PDF page numbers even for a fenced reply", async () => {
    boundary.start.mockResolvedValueOnce({
      run_id: "one",
      session_id: "s",
      document_id: "paper-one",
      mode: "card",
      status: "completed",
      output: "```json\n" + JSON.stringify(validCard()) + "\n```",
    });
    const run = await startResearchRun({ ...input(), mode: "card" });
    expect(run.status).toBe("completed");
    expect(run.answer).toContain("# paper-one");
    expect(run.answer).toContain("progress. [p.53]");
    expect(run.answer).toContain("reflection. [p.54]");
    expect(run.answer).toContain("## 三个自测问题");
    expect(run.cardEvidence).toEqual({
      version: 3,
      title: "paper-one",
      quotes: 2,
      questions: [53, 54, 53].map(page => expect.objectContaining({
        source: expect.objectContaining({ page, paperId: "paper-one" }),
      })),
      review: { status: "unavailable", items: [] },
    });
    expect(run.answer).not.toContain(validCard().sections[0].summary);
    expect(run.answer).toContain("观点核验未完成");
    expect(run.contextSummary?.truncated).toBe(true);
    expect(String(boundary.start.mock.calls[0][0].prompt).length).toBeLessThan(
      100000,
    );
  });
  it.each([
    "page",
    "quote",
    "repeat",
    "outside",
    "id",
    "unstructured",
    "inline-citation",
  ])("blocks %s mismatch before the answer can be saved", async (kind) => {
    const card = validCard();
    if (kind === "page") card.sections[0].page = 54;
    if (kind === "quote")
      card.sections[0].quote = "Model hallucination from another article.";
    if (kind === "repeat") card.sections[1] = card.sections[0];
    if (kind === "outside") card.sections[0].page = 71;
    if (kind === "inline-citation")
      card.sections[0].summary = "False page [p.2]";
    boundary.start.mockResolvedValueOnce({
      run_id: "bad",
      session_id: "s",
      document_id: kind === "id" ? "other-paper" : "paper-one",
      mode: "card",
      status: "completed",
      output: kind === "unstructured" ? "## RAG" : JSON.stringify(card),
    });
    const run = await startResearchRun({ ...input(), mode: "card" });
    expect(run.status).toBe("failed");
    expect((await getResearchRun(run.id)).answer).toBe("");
    expect(run.cardEvidence).toBeUndefined();
  });
  it("rejects empty or foreign sources before model invocation", async () => {
    const r = input();
    r.mode = "card";
    await expect(startResearchRun({ ...r, paperId: "other" })).rejects.toThrow(
      /版本/,
    );
    r.context.pages = [{ page: 1, text: "  " }];
    await expect(startResearchRun(r)).rejects.toThrow(/可读正文/);
    expect(boundary.start).not.toHaveBeenCalled();
  });
  it("samples both ends of a long paper and does not reuse the previous paper", async () => {
    await startResearchRun({ ...input(), mode: "card" });
    const r = input();
    r.mode = "card";
    r.paperId = "second";
    r.context.paper = paper("second");
    r.context.pages = Array.from({ length: 140 }, (_, i) => ({
      page: i + 1,
      text: "课堂材料".repeat(500),
    }));
    const result = await startResearchRun(r);
    const packet = boundary.start.mock.calls[1][0];
    expect(packet.prompt).not.toContain("Learners monitor");
    expect(packet.session_id).toBeUndefined();
    expect(result.contextSummary?.pages).toHaveLength(64);
    expect(result.contextSummary?.pages).toEqual(
      expect.arrayContaining([1, 140]),
    );
    expect(result.contextSummary?.truncated).toBe(true);
  });
  it.each([false, true])(
    "buffers model tokens and checks the saved revision after polling (changed=%s)",
    async (changed) => {
      const r = input();
      r.mode = "card";
      const pages = validCard().sections.map((s, i) => ({
        page: i + 1,
        text: s.quote,
      }));
      const doc = await importPaper({
        bytes: Buffer.from("card test fixture"),
        filename: "paper-one.pdf",
        title: "paper-one",
        contentRevision: "rev1",
        pages,
      });
      r.paperId = doc.id;
      r.context = { paper: doc, pages, notes: [], knowledge: [] };
      const remote = {
        run_id: "poll",
        session_id: "s",
        document_id: doc.id,
        mode: "card",
      };
      boundary.start.mockResolvedValueOnce({
        ...remote,
        status: "running",
        output: "partial, unverified RAG",
      });
      const run = await startResearchRun(r);
      expect(run.answer).toBe("");
      boundary.status.mockResolvedValueOnce({
        ...remote,
        status: "running",
        output: JSON.stringify(validCard()),
        card_review: { status: "reviewing" },
      });
      const reviewing = await getResearchRun(run.id);
      expect(reviewing.cardReviewing).toBe(true);
      expect(reviewing.answer).toBe("");
      if (changed)
        await mutateWorkspace((state) => {
          state.papers[0].contentRevision = "rev2";
        });
      const card = validCard();
      card.sections.forEach((s, i) => (s.page = i + 1));
      boundary.status.mockResolvedValueOnce({
        ...remote,
        status: "completed",
        output: JSON.stringify(card),
        card_review: reviewResponse(),
      });
      const done = await getResearchRun(run.id);
      expect(done.status).toBe(changed ? "failed" : "completed");
      if (changed) expect(done.answer).toBe("");
      else expect(done.answer).toContain("progress. [p.1]");
    },
  );
});
describe("separate paper card reviewer", () => {
  const fake = (
    review: ResearchBackendRun["card_review"],
    card = validCard(),
  ) => {
    boundary.start.mockResolvedValueOnce({
      run_id: "review",
      session_id: "r",
      document_id: "paper-one",
      mode: "card",
      status: "completed",
      output: JSON.stringify(card),
      card_review: review,
    });
    return startResearchRun({ ...input(), mode: "card" });
  };
  it.each(["unique", "ambiguous", "truncated", "distant", "short"])(
    "checks a reviewer page correction against the PDF (%s)",
    async (kind) => {
      const card = validCard();
      const req = input();
      req.context.paper.pageCount = 3;
      card.sections[0].page = kind === "distant" ? 3 : 2;
      card.sections[1].page = 3;
      if (kind === "short") card.sections[0].quote = "A short quote.";
      req.context.pages = [
        { page: 1, text: card.sections[0].quote },
        {
          page: 2,
          text:
            kind === "truncated" ? "x".repeat(39000) : "A different sentence.",
        },
        {
          page: 3,
          text:
            card.sections[1].quote +
            (kind === "ambiguous" ? card.sections[0].quote : ""),
        },
      ];
      const review = reviewResponse();
      Object.assign(review.items[1], { corrected_page: 1 });
      boundary.start.mockResolvedValueOnce({
        run_id: "relocate",
        session_id: "r",
        document_id: "paper-one",
        mode: "card",
        status: "completed",
        output: JSON.stringify(card),
        card_review: review,
      });
      const result = await startResearchRun({ ...req, mode: "card" });
      if (kind === "unique") {
        expect(result.status).toBe("completed");
        expect(result.cardEvidence?.review?.items[0]).toMatchObject({
          originalPage: 2,
          page: 1,
        });
        expect(result.answer).toContain("progress. [p.1]");
        expect(result.answer).not.toContain("[p.2]");
      } else {
        expect(result.status).toBe("failed");
        expect(result.answer).toBe("");
      }
    },
  );
  it.each(["contradicted", "partial", "insufficient"])(
    "omits %s claims from the saved card without hiding verified evidence",
    async (v) => {
      const result = await fake(reviewResponse(v));
      const card = validCard();
      expect(result.cardEvidence?.review?.items.map((i) => i.page)).toEqual([
        53, 54,
      ]);
      expect(result.cardEvidence?.review?.items[1].verdict).toBe(v);
      expect(result.answer).toContain(card.sections[0].summary);
      expect(result.answer).toContain(card.sections[1].quote);
      expect(result.answer).not.toContain(card.sections[1].summary);
      expect(result.answer).not.toContain(card.sections[1].heading);
      expect(result.answer).not.toContain(card.questions[0]);
      expect((await getResearchRun(result.id)).answer).toBe(result.answer);
      expect(boundary.status).not.toHaveBeenCalled();
    },
  );
  it.each(["missing", "repeat", "extra", "wrong", "reason", "timeout"])(
    "does not endorse a %s verdict set",
    async (v) => {
      const review = reviewResponse();
      if (v === "missing") review.items.pop();
      if (v === "repeat") review.items[0].index = 1;
      if (v === "extra") review.items.push(review.items[0]);
      if (v === "wrong") review.items[0].verdict = "perfect";
      if (v === "reason") review.items[1].reason = "  ";
      if (v === "timeout") review.status = "unavailable";
      const result = await fake(review);
      expect(result.cardEvidence?.review).toEqual({
        status: "unavailable",
        items: [],
      });
      expect(result.answer).not.toContain(validCard().sections[0].summary);
      expect(result.answer).toContain(validCard().sections[0].quote);
    },
  );
  it("cannot forge verdicts in the original model response", async () => {
    const result = await fake(undefined, {
      ...validCard(),
      review: reviewResponse(),
    } as ReturnType<typeof validCard>);
    expect(result.status).toBe("failed");
    expect(result.answer).toBe("");
  });
  it.each(["20%", "2025"])("overrides invented number %s", async (value) => {
    const card = validCard();
    card.sections[1].summary = "实际增长 " + value;
    const result = await fake(reviewResponse(), card);
    expect(result.cardEvidence?.review?.items[1].verdict).toBe("partial");
    expect(result.answer).not.toContain(value);
  });
  it("flags a polarity change even if the model accepted it", async () => {
    const { readCardReview } = await import("@/lib/research/card-review");
    const card = validCard();
    card.sections[0].summary = "这项干预显著提高了数学成绩。";
    card.sections[0].quote = "这项干预并未显著提高数学成绩。";
    expect(
      readCardReview(reviewResponse(), card.sections).items[0].verdict,
    ).toBe("insufficient");
  });
});

describe("bound reports for a theoretical paper", () => {
  function current(mode: "card" | "analyze") {
    const r = input();
    r.mode = mode;
    r.context.paper.title = "唯物史观与“共同富裕”_示例作者";
    r.context.paper.pageCount = 2;
    r.context.pages = [
      {
        page: 1,
        text: "本篇论文立足唯物史观分析共同富裕的历史条件与生产方式。",
      },
      { page: 2, text: "中国式现代化是全体人民共同富裕的现代化。" },
    ];
    r.context.memory = { items: [{ text: "旧文 PMMA 光照热解" }] } as never;
    r.context.notes = [
      {
        paperId: r.paperId,
        confirmed: true,
        body: "错误的RAG总结",
        sources: [],
      },
    ] as never;
    return r;
  }
  for (const mode of ["card", "analyze"] as const) {
    it(
      mode +
        " sends only this paper and does not stream foreign reasoning or endorse topic drift",
      async () => {
        const r = current(mode);
        const remote = {
          run_id: "fresh",
          session_id: "independent",
          document_id: r.paperId,
          mode,
          status: "completed",
          card_review: reviewResponse(),
        };
        const sections = [
          {
            heading: "光照试验",
            summary: "采用锥形量热仪测量聚合物热解。",
            quote: r.context.pages[0].text,
            page: 1,
          },
          {
            heading: "核心观点",
            summary: "中国式现代化指向全体人民共同富裕。",
            quote: r.context.pages[1].text,
            page: 2,
          },
        ];
        boundary.start.mockResolvedValueOnce({
          ...remote,
          output: JSON.stringify({
            title: r.context.paper.title,
            sections,
            questions: ["提示学习？", "推荐系统？", "RAG？"],
          }),
        });
        const done = await startResearchRun(r);
        const request = boundary.start.mock.calls[0][0];
        expect(request.prompt).toContain("唯物史观");
        expect(request.prompt).toContain(r.context.pages[1].text);
        expect(request.prompt).not.toMatch(/PMMA|RAG|Learners monitor/);
        expect(request.session_id).toBeUndefined();
        expect(request.document_context).toMatchObject({
          card_review: true,
          evidence_version: 3,
        });
        expect(done.cardEvidence?.version).toBe(3);
        expect(done.cardEvidence?.review?.items[0].verdict).toBe(
          "insufficient",
        );
        expect(done.answer).toContain("全体人民共同富裕");
        expect(done.answer).toContain("[p.2]");
        expect(JSON.stringify(done)).not.toMatch(
          /PMMA|量热仪|光照试验|提示学习|推荐系统|RAG/,
        );
        expect(done.answer.includes("三个自测问题")).toBe(mode === "card");
      },
    );
    it(
      mode +
        " refuses an unstructured final result instead of displaying an unrelated article",
      async () => {
        const r = current(mode);
        boundary.start.mockResolvedValueOnce({
          run_id: "wrong",
          session_id: "separate",
          document_id: r.paperId,
          mode,
          status: "completed",
          output: "PMMA 光照热解和烟气毒性",
        });
        const done = await startResearchRun(r);
        expect(done.status).toBe("failed");
        expect(done.answer).toBe("");
        expect((await getResearchRun(done.id)).answer).toBe("");
      },
    );
  }
});

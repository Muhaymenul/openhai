import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResearchBackendRun } from "@/lib/agent/research-provider";
import { closeIndex } from "@/lib/library/index-db";
import { prepareLearningInput } from "@/lib/research/learning-input";
import { updatePreferences } from "@/lib/research/memory/core";
import {
  getResearchRun,
  startResearchRun,
} from "@/lib/research/paperflow-client";
import { createReviewDeck, listReviewDecks } from "@/lib/research/review/core";
import { parseReviewMarkdown } from "@/lib/research/review/parse";
import { digest, importPaper, researchContext } from "@/lib/research/store";

const provider = vi.hoisted(() => ({
  start:
    vi.fn<(params: Record<string, unknown>) => Promise<ResearchBackendRun>>(),
  status: vi.fn<(id: string) => Promise<ResearchBackendRun>>(),
}));
vi.mock("@/lib/agent/registry", () => ({
  getResearchProvider: () => provider,
}));

const title = "Community orchard study";
const questions = [
  {
    question: "How often did volunteers measure soil moisture?",
    answer:
      "The volunteers measured soil moisture every morning during the six-week orchard study.",
    source: "p2",
    quote: "Volunteers measured soil moisture every morning for six weeks.",
  },
  {
    question: "What was the purpose of the rain gauges?",
    answer:
      "The rain gauges recorded precipitation separately for each orchard plot in the study.",
    source: "p2",
    quote:
      "Rain gauges recorded precipitation separately for each orchard plot.",
  },
  {
    question: "Which seedlings were excluded from the survival analysis?",
    answer:
      "The survival analysis excluded seedlings planted after the start of the experiment.",
    source: "p2",
    quote:
      "The survival analysis excluded seedlings planted after the experiment began.",
  },
];
const passage = questions.map((q) => q.quote).join(" ");
const pages = [
  { page: 1, text: "Orchard boundaries and plot locations." },
  { page: 2, text: passage + " A separate appendix discusses compost." },
];

let directory: string;
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "quiz-grounding-"));
  vi.stubEnv("PAPERNOOK_DATA_DIR", directory);
  vi.stubEnv("RESEARCH_DATA_DIR", path.join(directory, "research"));
  vi.stubEnv("NODE_ENV", "test");
  provider.start.mockReset();
  provider.status.mockReset();
});
afterEach(() => {
  closeIndex();
  vi.unstubAllEnvs();
  fs.rmSync(directory, { recursive: true, force: true });
});

async function quiz(
  output: unknown = { title, questions },
  scope: "paper" | "selection" = "paper",
  remoteId?: string,
  outcome = "completed",
  count = 3,
  material = pages,
) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  // The fixture supplies extracted text separately. Standard Helvetica
  // encodes only Latin characters in the synthetic PDF container.
  for (const { text } of material)
    pdf
      .addPage()
      .drawText(/[^\x20-\x7e]/.test(text) ? "Text supplied in pages" : text, {
        font,
        size: 9,
        x: 25,
        y: 760,
        maxWidth: 500,
      });
  const paper = await importPaper({
    title,
    bytes: await pdf.save(),
    filename: "orchard.pdf",
    pages: material,
    contentRevision: digest(material),
  });
  await updatePreferences("UNRELATED-MEMORY", 1);
  const context = await researchContext(paper.id);
  context.related = [
    {
      paper: { ...paper, id: "unrelated", title: "UNRELATED-PAPER" },
      pages: [{ page: 1, text: "UNRELATED-PASSAGE" }],
      notes: [],
    },
  ];
  const input = await prepareLearningInput({
    paperId: paper.id,
    mode: "ask",
    question: "UNRELATED-PRIOR-QUESTION",
    learning: { task: "quiz", source: { kind: scope }, count },
    selection:
      scope === "selection"
        ? { page: 2, text: passage, contentRevision: paper.contentRevision }
        : undefined,
    context,
  });
  const remote = {
    run_id: "quiz-run",
    session_id: "quiz-session",
    document_id: paper.id,
    mode: "ask",
  };
  if (outcome === "offline")
    provider.start.mockRejectedValue(
      new Error("分析服务未连接，请联系管理员。"),
    );
  else provider.start.mockResolvedValue({ ...remote, status: "queued" });
  provider.status.mockResolvedValue({
    ...remote,
    document_id: remoteId ?? paper.id,
    status: outcome,
    output: typeof output === "string" ? output : JSON.stringify(output),
  });
  const pending = await startResearchRun(input);
  expect(pending.status).toBe(outcome === "offline" ? "completed" : "queued");
  const run = await getResearchRun(pending.id);
  return { paper, run, request: provider.start.mock.calls[0][0] };
}

describe("quiz evidence from generation to review", () => {
  it("includes the paper in the first model turn and preserves the verified page and quote", async () => {
    const { request, paper, run } = await quiz();
    expect(request.prompt).toContain(title);
    expect(request.prompt).toContain(questions[0].quote);
    expect(request.prompt).toContain("p2");
    expect(JSON.stringify(request)).not.toContain("UNRELATED-");
    expect(request.session_id).toBeUndefined();
    expect(run.status).toBe("completed");
    const parsed = parseReviewMarkdown(run.answer);
    expect(parsed).toHaveLength(3);
    const deck = await createReviewDeck({
      paperId: paper.id,
      runId: run.id,
      questions: parsed,
      actionId: "save-quiz",
    });
    expect(deck.questions).toHaveLength(3);
    deck.questions.forEach((item, i) => {
      expect(item.question).toBe(questions[i].question);
      expect(item.sources).toContainEqual(
        expect.objectContaining({
          paperId: paper.id,
          contentRevision: paper.contentRevision,
          page: 2,
          quote: questions[i].quote,
        }),
      );
    });
  });

  it("limits selection quizzes to the selected passage, including on the same page", async () => {
    const { request } = await quiz(undefined, "selection");
    expect(request.prompt).toContain(questions[0].quote);
    expect(JSON.stringify(request)).not.toMatch(
      /boundaries|compost|UNRELATED-/,
    );
  });

  it("does not pass an unrelated acronym or invented proportion on a shared topic", async () => {
    const { run } = await quiz({
      questions: [
        {
          source: "p2.1",
          question: questions[0].question + "RAG模型？",
          answer: questions[0].answer,
        },
        {
          source: "p2.2",
          question: questions[1].question,
          answer: questions[1].answer + " 95%",
        },
      ],
    });
    expect(run.status).toBe("completed");
    expect(run.answer).not.toMatch(/RAG|95%/);
    expect(run.answer).toContain("原文填空");
  });

  it("accepts a numbered sentence with no title or quote and repairs partial results", async () => {
    const { run, paper, request } = await quiz({
      extra: "ignored",
      questions: [
        {
          source: "p2.1",
          question: questions[0].question,
          answer: questions[0].answer,
        },
        { broken: true },
        {
          source: "p2.1",
          question: questions[0].question,
          answer: questions[0].answer,
        },
        {
          source: "p2.2",
          question: "推荐系统为什么使用提示学习？",
          answer: "推荐系统。",
        },
      ],
    });
    expect(request.prompt).toContain("p2.1");
    expect(run.status).toBe("completed");
    expect(run.answer).not.toContain("推荐系统");
    const parsed = parseReviewMarkdown(run.answer);
    expect(parsed).toHaveLength(3);
    expect(parsed[0].question).toBe(questions[0].question);
    expect(parsed[1].question).toContain("【原文填空】");
    expect(run.agents?.[2].output).toContain("2 道");
    const deck = await createReviewDeck({
      paperId: paper.id,
      runId: run.id,
      actionId: "save-repaired",
      questions: parsed,
    });
    expect(deck.questions[0].sources?.[0]).toMatchObject({
      page: 2,
      quote: questions[0].quote,
    });
    expect(deck.questions[1].sources?.[0]?.quote).toContain(
      parsed[1].answer.split("\n")[0],
    );
  });

  it("recovers unique evidence from a wrong page label and skips fabricated excerpts", async () => {
    const { run } = await quiz({
      questions: [
        { ...questions[0], source: "p1" },
        {
          ...questions[1],
          quote: "The entire experiment was conducted underwater.",
        },
        questions[2],
      ],
    });
    expect(run.status).toBe("completed");
    expect(run.quizEvidence?.[0]).toMatchObject({
      page: 2,
      quote: questions[0].quote,
    });
    expect(run.answer).not.toContain("underwater");
    expect(run.answer).not.toContain(questions[1].question);
    expect(run.answer).toContain(questions[2].question);
  });

  it.each(["completed", "failed", "offline"])(
    "produces selection-only exercises when the provider has no usable questions (%s)",
    async (outcome) => {
      const { run } = await quiz(
        {
          title: "A different study",
          questions: [{ ...questions[0], question: "推荐系统？" }],
        },
        "selection",
        undefined,
        outcome,
      );
      expect(run.status).toBe("completed");
      expect(run.answer).not.toMatch(/推荐系统|boundaries|compost|UNRELATED-/);
      const items = parseReviewMarkdown(run.answer);
      expect(items).toHaveLength(3);
      items.forEach((item, i) => {
        expect(item.question).toContain("【原文填空】");
        const ref = run.quizEvidence?.[i];
        expect(ref?.page).toBe(2);
        expect(passage).toContain(ref?.quote);
        expect(ref?.quote).toContain(item.answer.split("\n")[0]);
      });
    },
  );

  it("keeps cancelled quizzes cancelled", async () => {
    const { run } = await quiz(undefined, "selection", undefined, "cancelled");
    expect(run.status).toBe("cancelled");
    expect(run.answer).toBe("");
    expect(await listReviewDecks()).toEqual([]);
  });

  it("rejects responses for a different document", async () => {
    const { run: wrong } = await quiz(undefined, "paper", "other-paper");
    expect(wrong.status).toBe("failed");
    expect(wrong.answer).toBe("");
    expect(await listReviewDecks()).toEqual([]);
  });
});

describe("quiz sizes and clean material", () => {
  const text = [
    "古典政治经济学认为自由市场能够实现各阶级的普遍富裕。",
    "作者从马克思的经典文本中提炼出三重历史前提。",
    "科学的社会管理为实现共同富裕提供重要保障。",
    "生产资料社会所有制是共同富裕的根本支撑。",
    "高度发达的社会生产力为共同富裕提供物质基础。",
    "分配制度与生产方式之间存在密切联系。",
  ];
  const bad = [
    "教研阅记研究的英文字母为 T h e p r o d u c t i o n。",
    "社会生产关系的本质是 xQwRtYpKdLzQ。",
    "共同富裕达到相当高的水平\uFFFD\uFFFD\uFFFD。",
    "这些概念在原文标为(cid:9843)特殊编码。",
    "锟斤拷是生产方式的研究对象。",
  ];
  const material = [
    { page: 1, text: ["共同富裕研究", ...text.slice(0, 3), ...bad].join("\n") },
    {
      page: 2,
      text: [
        "共同富裕研究",
        ...text.slice(3),
        "参考文献",
        "参考书名是绝不应纳入的其他文章。",
      ].join("\n"),
    },
    {
      page: 3,
      text: "Social Sciences in China\nABSTRACTS\nEnglish studies of unrelated artificial intelligence.\n这是期刊所附其他文章的内容。",
    },
  ];
  it.each([1, 2, 3, 4, 5])(
    "saves exactly %i items with matching references from clean sentences",
    async (count) => {
      const { request, run, paper } = await quiz(
        "{}",
        "paper",
        undefined,
        "completed",
        count,
        material,
      );
      expect(request.prompt).toContain("出 " + count + " 道");
      for (const needle of [
        ...bad,
        "ABSTRACTS",
        "其他文章的内容",
        "参考书名",
        "共同富裕研究",
      ]) {
        expect(request.prompt).not.toContain(needle);
        expect(run.answer).not.toContain(needle);
      }
      const result = parseReviewMarkdown(run.answer);
      expect(result).toHaveLength(count);
      expect(run.quizEvidence).toHaveLength(count);
      for (const item of result) expect(item.question).not.toMatch(/[a-zA-Z]/);
      const deck = await createReviewDeck({
        paperId: paper.id,
        runId: run.id,
        actionId: "new-size",
        questions: result,
      });
      expect(deck.questions).toHaveLength(count);
      expect(deck.questions.map((q) => q.sources[0].quote)).toEqual(
        run.quizEvidence?.map((s) => s.quote),
      );
    },
  );
  it("rejects garbage in either field and cannot use an excluded page via legacy quote", async () => {
    const { run } = await quiz(
      {
        questions: [
          {
            source: "p1.1",
            question: "自由市场的 T h e d a t a 是什么？",
            answer: "自由市场具有重要作用。",
          },
          {
            source: "p1.2",
            question: "作者从哪些经典文本提炼前提？",
            answer: "作者从经典文本 xyzqwer 提炼而来。",
          },
          {
            source: "p3",
            quote: "这是期刊所附其他文章的内容。",
            question: "期刊所附的文章是什么？",
            answer: "这是其他文章的内容。",
          },
          {
            source: "p2.1",
            question: "生产资料社会所有制发挥什么作用？",
            answer: "它是共同富裕的根本支撑。",
          },
        ],
      },
      "paper",
      undefined,
      "completed",
      4,
      material,
    );
    expect(run.answer).toContain("生产资料社会所有制发挥什么作用");
    expect(run.answer).not.toMatch(/xyzqwer|d a t a|期刊所附/);
    expect(run.quizEvidence).toHaveLength(4);
  });
  it("keeps a genuine technical term in a Chinese question and avoids padding a short source", async () => {
    const { run } = await quiz(
      {
        questions: [
          {
            source: "p1.1",
            question: "研究中的 PDF 文件如何处理？",
            answer: "作者对 PDF 文件执行文本提取。",
          },
        ],
      },
      "paper",
      undefined,
      "completed",
      5,
      [{ page: 1, text: "研究中作者对 PDF 文件执行文本提取。" }],
    );
    expect(run.answer).toContain("PDF 文件如何处理");
    expect(run.quizEvidence).toHaveLength(1);
    expect(run.agents?.[2].output).toContain("5 题");
  });
  it("does not force local English into a Chinese paper", async () => {
    const { run, request } = await quiz(
      {},
      "paper",
      undefined,
      "completed",
      5,
      [
        { page: 1, text: text.slice(0, 2).join("") },
        {
          page: 2,
          text: "English sentences about common prosperity are translated again.",
        },
      ],
    );
    expect(request.prompt).not.toContain("English sentences");
    expect(run.answer).not.toContain("English sentences");
    expect(run.quizEvidence).toHaveLength(2);
  });

  it("explains an unreadable page without asking the model or inventing questions", async () => {
    await expect(
      quiz("{}", "paper", undefined, "completed", 2, [
        { page: 1, text: bad.join("\n") },
      ]),
    ).rejects.toThrow(/清晰原句/);
    expect(provider.start).not.toHaveBeenCalled();
  });
  it("keeps legible English hyphenated across a line and filters the reference section", async () => {
    const { run, request } = await quiz(
      {},
      "paper",
      undefined,
      "completed",
      2,
      [
        {
          page: 1,
          text: "Volunteers measured soil mois-\nture every morning for six weeks.\nReferences\nOther unrelated text appeared after the article.",
        },
      ],
    );
    expect(request.prompt).not.toContain("Other unrelated");
    expect(run.quizEvidence?.[0]?.quote).toContain("soil moisture");
    expect(run.answer).not.toContain("mois- ture");
  });
});

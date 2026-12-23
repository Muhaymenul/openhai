import { describe, expect, it, vi } from "vitest";
import {
  paperEvidenceHash,
  verifiedPaperCard,
} from "@/lib/research/paper-card";
import { sentenceReview, cardQuestions } from "@/lib/research/card-sentences";
import type { CardReviewItem } from "@/lib/research/types";
import { matchesPdfQuote } from "@/lib/research/pdf-quote";
import type { ResearchContext, ResearchRun } from "@/lib/research/types";

vi.mock("@/lib/research/store", () => ({}));

const source: ResearchContext = {
  paper: {
    id: "source-paper",
    title: "城乡阅读史",
    authors: "示例作者",
    filename: "reading.pdf",
    year: "2026",
    topic: "阅读",
    tags: [],
    readStatus: "reading",
    pageCount: 15,
    textStatus: "ready",
    contentRevision: "one",
    pdfEtag: "pdf",
    version: 1,
    lastReadPage: 1,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    library: { topic: "papers", slug: "reading" },
  },
  pages: [
    { page: 1, text: "本文关心的研\n 究 问题是， 乡村的读者如何接触报刊？" },
    { page: 4, text: "作者梳 理历年目录，追溯地方刊物在各地的流传过程。" },
    { page: 8, text: "地方志保留了由 New York Times 转载的两封读者来信。" },
    { page: 9, text: "研究设计包含对自愿参加的读者进行深度访谈。" },
    {
      page: 15,
      text: "这些材料仅 限于已保存的书信，尚不足以说明所有读者的情况。",
    },
  ],
  notes: [],
  knowledge: [],
};

const sections = source.pages.map(({ page, text }) => ({
  page,
  quote: text,
  heading: "未审核的小标题",
  summary: "这条概括不得显示。",
}));

function render(mode: "card" | "analyze", entries = sections) {
  const run: ResearchRun = {
    id: "report",
    paperId: source.paper.id,
    contentRevision: source.paper.contentRevision,
    paperSnapshot: paperEvidenceHash(source),
    status: "completed",
    mode,
    question: "研读本文",
    answer: "",
    createdAt: source.paper.createdAt,
    updatedAt: source.paper.updatedAt,
  };
  return verifiedPaperCard(
    run,
    JSON.stringify({
      title: source.paper.title,
      sections: entries,
      sourceOnly: true,
    }),
    source,
    {
      status: "completed",
      items: entries.map((_, index) => ({
        index: index + 1,
        verdict: "supported",
        reason: "错误背书",
      })),
    },
  );
}

describe("source-only paper reports", () => {
  it.each(["card", "analyze"] as const)(
    "labels and quotes verified passages in %s without draft claims",
    async (mode) => {
      const { status, answer, cardEvidence } = await render(mode);
      expect(status).toBe("completed");
      expect(cardEvidence?.review).toEqual({
        status: "unavailable",
        items: [],
      });
      expect(answer).toContain(
        (mode === "card" ? "结构化论文卡" : "研究方法与证据") +
          "（原文摘录版）",
      );
      expect(answer).toContain("未能生成可核验的概括");
      expect(answer).not.toMatch(
        /未审核|概括不得显示|错误背书|研 究|梳 理|仅 限/,
      );
      expect(answer).toContain("研究问题与论证起点");
      expect(answer).toContain("论证思路与条件");
      expect(answer).toContain("文本依据");
      expect(answer).toContain("研究方法与材料");
      expect(answer).toContain("适用范围与局限");
      expect(answer).toContain("New York Times");
      expect(answer.includes("三个自测问题")).toBe(mode === "card");
      const quoted = Array.from(answer.matchAll(/^> (.+) \[p\.(\d+)\]$/gm));
      expect(quoted.map((line) => Number(line[2]))).toEqual([1, 4, 8, 9, 15]);
      quoted.forEach((line, index) => {
        expect(matchesPdfQuote(source.pages[index].text, line[1])).toBe(true);
      });
    },
  );

  it.each(["analyze", "card"] as const)("skips only stacked leading PDF footnotes in %s",async mode=>{
    const body="参见《地方读者史》中①书信和②访谈资料。";
    const quote="⑧ \n⑨ "+body;
    const pages=[source.pages[0],{page:4,text:quote}];
    const context={...source,pages};
    const run:ResearchRun={
      id:"footnotes",paperId:source.paper.id,contentRevision:source.paper.contentRevision,
      paperSnapshot:paperEvidenceHash(context),status:"completed",mode,question:"研读本文",
      answer:"",createdAt:source.paper.createdAt,updatedAt:source.paper.updatedAt,
    };
    const generate=(q:string)=>verifiedPaperCard(run,JSON.stringify({
      title:source.paper.title,sourceOnly:true,sections:[sections[0],{...sections[1],quote:q}],
    }),context);
    const result=await generate(quote);
    expect(result.status).toBe("completed");
    expect(result.answer).toContain("> "+body+" [p.4]");
    if(mode==="card") expect(result.cardEvidence?.questions?.[1].source.quote).toBe(body);
    expect(matchesPdfQuote(pages[1].text,body)).toBe(true);
    expect(pages[1].text).toBe(quote);
    expect((await generate("⑦⑨ "+body)).status).toBe("failed");
  });

  it("blocks a real passage assigned to another page even in source-only mode", async () => {
    const result = await render("analyze", [
      { ...sections[0], page: 4 },
      ...sections.slice(1),
    ]);
    expect(result.status).toBe("failed");
    expect(result.answer).toBe("");
    expect(result.cardEvidence).toBeUndefined();
  });
});

it.each(["card", "analyze"] as const)(
  "counts a single reviewed claim separately from supplementary quotes in %s",
  async (mode) => {
    const run: ResearchRun = {
      id: "mixed",
      paperId: source.paper.id,
      contentRevision: source.paper.contentRevision,
      paperSnapshot: paperEvidenceHash(source),
      status: "completed",
      mode,
      question: "研读本文",
      answer: "",
      createdAt: source.paper.createdAt,
      updatedAt: source.paper.updatedAt,
    };
    const report = (page: number) =>
      verifiedPaperCard(
        run,
        JSON.stringify({
          title: source.paper.title,
          sections: [
            {
              ...sections[0],
              heading: "问题",
              summary: "探讨乡村读者接触报刊的途径。",
            },
          ],
          extraQuotes: [{ page, quote: sections[1].quote }],
        }),
        source,
        {
          status: "completed",
          items: [
            { index: 1, verdict: "supported", reason: "原文讲到乡村读者。" },
          ],
        },
      );
    const ok = await report(4);
    expect(ok.cardEvidence?.quotes).toBe(2);
    expect(ok.cardEvidence?.review?.items).toHaveLength(1);
    expect(ok.answer).toContain("探讨乡村读者");
    expect(ok.answer).toContain("补充原文");
    expect(ok.answer).toContain("作者梳理历年目录");
    expect((await report(8)).status).toBe("failed");
  },
);

describe("paragraph reports", () => {
  const first = "乡村的读者如何接触报刊？作者对读者进行深度访谈，追溯刊物的流传过程。";
  const second = "RAG检索实验改变了读者的生活方式。";
  async function paragraphs(review?: unknown, page = 1) {
    const run: ResearchRun = {
      id: "paragraph", paperId: source.paper.id, contentRevision: source.paper.contentRevision,
      paperSnapshot: paperEvidenceHash(source), status: "completed", mode: "analyze",
      question: "研究方法", answer: "", createdAt: source.paper.createdAt, updatedAt: source.paper.updatedAt,
    };
    return verifiedPaperCard(run, JSON.stringify({
      title: source.paper.title, narrative: true, questions: [],
      sections: [
        { ...sections[0], page, heading: "研究思路", summary: first },
        { ...sections[1], heading: "证据", summary: second },
      ],
    }), source, review);
  }
  it("retains a paragraph when review times out but removes foreign claims", async () => {
    const run = await paragraphs();
    expect(run.status).toBe("completed");
    expect(run.answer).toContain(first);
    expect(run.answer).toContain("待复核");
    expect(JSON.stringify(run)).not.toContain(second);
    expect(run.cardEvidence?.review?.status).toBe("unavailable");
    expect(run.cardEvidence?.review?.items).toEqual([]);
    expect(run.cardEvidence?.review?.local).toHaveLength(1);
    const local = run.cardEvidence?.review?.local?.[0];
    expect(local).not.toHaveProperty("verdict");
    expect(local?.sentences?.map(s=>s.text).join("")).toBe(first);
    expect(local?.sentences?.[0].source?.page).toBe(1);
    expect([4,9]).toContain(local?.sentences?.[1].source?.page);
    expect(local?.sentences?.[1].status).toBe("related");
  });
  it.each(["partial", "supported", "contradicted"])("applies %s independently of source checks", async (verdict) => {
    const run = await paragraphs({status:"completed",items:[
      { index: 1, verdict, reason:"审阅原文" },
      { index: 2, verdict:"supported", reason:"审阅原文" },
    ]});
    expect(run.status).toBe("completed");
    expect(run.answer.includes(first)).toBe(verdict !== "contradicted");
    expect(JSON.stringify(run)).not.toContain(second);
    if (verdict === "contradicted") expect(JSON.stringify(run)).not.toContain(first);
  });
  it("still rejects a fabricated page", async () => {
    expect((await paragraphs(undefined, 4)).status).toBe("failed");
  });
});

describe("complete paragraphs and usable question prompts", () => {
  const paperContext: ResearchContext = {
    ...source,
    paper: { ...source.paper, title: "唯物史观与共同富裕" },
    pages: [
      {
        page: 1,
        text: "作者运用唯物史观考察古典政治经济学对“共同富裕”的理解，追溯实现共同富裕的历史条件。",
      },
      { page: 4, text: "生产力的发展为实现共同富裕创造了物质条件。" },
    ],
  };
  const complete = "生产力的发展是实现共同富裕的物质条件。";
  async function generate(
    summary: string,
    mode: "card" | "analyze" = "card",
    reviewed = true,
    narrative = true,
  ) {
    const { paper } = paperContext;
    return verifiedPaperCard(
      {
        id: "complete",
        paperId: paper.id,
        contentRevision: paper.contentRevision,
        paperSnapshot: paperEvidenceHash(paperContext),
        status: "completed",
        mode,
        question: "研读本文",
        answer: "",
        createdAt: paper.createdAt,
        updatedAt: paper.updatedAt,
      },
      JSON.stringify({
        title: paper.title,
        ...(narrative ? { narrative } : {}),
        sections: paperContext.pages.map(({ page, text }, i) => ({
          heading: i ? "结论" : "研究思路",
          summary: i ? complete : summary,
          page,
          quote: text,
        })),
      }),
      paperContext,
      reviewed
        ? {
            status: "completed",
            items: [
              { index: 1, verdict: "supported", reason: summary },
              { index: 2, verdict: "supported", reason: "材料说明物质条件。" },
            ],
          }
        : undefined,
    );
  }

  it.each([
    "作者采用唯物史观的概念框架，从古典政治经济学对",
    "作者的核心发现是：实现",
    "作者最终指出，在唯物史观视域中，对",
    "作者运用唯物史观考察古典政治经济学，",
    "作者指出，实现共同富裕的条件是...",
  ])("does not store an endorsed unfinished summary: %s", async (summary) => {
    const run = await generate(summary);
    expect(run.status).toBe("completed");
    expect(JSON.stringify(run)).not.toContain(summary);
    expect(run.answer).toContain("概括不完整");
    expect(run.answer).toContain(paperContext.pages[0].text + " [p.1]");
    expect(run.answer).toContain(complete);
    expect(run.cardEvidence?.review?.items.map((item) => item.verdict)).toEqual([
      "insufficient",
      "supported",
    ]);
  });

  it("suppresses only unfinished method paragraphs when review fails", async () => {
    const fragment = "作者以唯物史观为基础，追溯了";
    const run = await generate(fragment, "analyze", false);
    expect(run.answer).toContain("概括不完整");
    expect(run.answer).not.toContain(fragment);
    expect(run.answer).toContain(complete);
    expect(run.cardEvidence?.review?.status).toBe("unavailable");
  });

  it.each([
    "作者强调：“要追溯实现共同富裕的历史条件。”",
    "实现共同富裕，\n需要考察生产力的发展（尤其是物质条件）。",
    "作者追溯共同富裕的历史条件。（这也涉及生产力的发展。）",
    'The author asks, "What conditions shape common prosperity?"',
  ])("keeps complete prose intact: %s", async (summary) => {
    const run = await generate(summary);
    expect(run.answer).toContain(summary.replace(/\s+/gu, " "));
    expect(run.cardEvidence?.review?.items[0]?.verdict).toBe("supported");
  });

  it("leaves earlier non-narrative reviewed summaries unchanged", async () => {
    const legacy = "共同富裕的历史条件";
    const run = await generate(legacy, "card", true, false);
    expect(run.answer).toContain(legacy);
    expect(run.cardEvidence?.review?.items[0]?.verdict).toBe("supported");
  });

  it("asks about the actual paper with one verified page per question", async () => {
    const report = await generate("作者追溯共同富裕的历史条件。");
    const questions = report.answer.split("## 三个自测问题")[1];
    expect(questions).toContain("共同富裕");
    expect(questions).toContain("生产力");
    expect(questions).not.toMatch(/…|第 \d 处引文/);
    expect(report.cardEvidence?.questions?.map(q=>q.source.page)).toEqual([1,4,1]);
    const sourceOnly = await render("card");
    const prompts = sourceOnly.answer.split("## 三个自测问题")[1];
    const tests = sourceOnly.cardEvidence?.questions;
    expect(tests?.map(q => q.source.page)).toEqual([1,8,15]);
    for (const {question,source: ref} of tests!) {
      expect(prompts).toContain(question + " [p." + ref.page + "]");
      expect(ref.quote).toEqual(source.pages.find(p=>p.page===ref.page)?.text);
    }
  });
});

describe("sentence-level grounding and visible quotation checks", () => {
  const run={paperId:"selected",contentRevision:"current"} as ResearchRun;
  const original="成熟的政治整合能力与强大的组织韧性";
  const typo=original.replace("治","洽");
  const quote="作者认为，"+original+"具有重要意义。";
  const other="作者讨论了农村地区的报刊传播路径。";
  const pages=new Map([[16,quote],[18,other]]);
  function review(claim:string):CardReviewItem {
    return {index:1,heading:"概括",verdict:"supported",reason:"对应原文",page:16,claim};
  }

  it.each(["作者提到“"+typo+"”。","作者提到"+typo+"。"])("repairs a uniquely matched typo, preserving the whole paragraph", first=>{
    const second="另有关于报刊传播路径的说明。";
    const item=review(first+" "+second);
    const result=sentenceReview(run,pages)(item.claim,16,quote,item,{
      evidence:[{text:first,page:16,quote},{text:second,page:18,quote:other}],
    });
    expect(result).toBe(first.replace(typo,original)+" "+second);
    expect(item.claim).toBe(result);
    expect(item.sentences?.map(s=>s.source?.page)).toEqual([16,18]);
    expect(item.sentences?.[0].corrections?.[0].source).toMatchObject({
      page:16,paperId:"selected",contentRevision:"current",
    });
    expect(quote).toContain(item.sentences?.[0].corrections?.[0].after);
  });

  it("does not rewrite ambiguous, qualified or non-verbatim claims",()=>{
    const claim="作者提到“"+typo+"”。";
    const item=review(claim);
    expect(sentenceReview(run,new Map([[16,quote],[17,quote]]))(claim,16,quote,item)).toBe(claim);
    expect(item.sentences?.[0]).toMatchObject({status:"check",reason:expect.stringContaining("转述")});
    const denied="作者认为“"+original.replace("政治","不治")+"”。";
    expect(sentenceReview(run,pages)(denied,16,quote,item)).toBe(denied);
  });

  it("rejects fabricated pointers, even when familiar words are present",()=>{
    const claim="作者据此论述政治整合能力。";
    const item=review(claim);
    sentenceReview(run,pages)(claim,16,quote,item,{evidence:[{text:claim,page:18,quote}]});
    expect(item.verdict).toBe("partial");
    expect(item.sentences?.[0].status).toBe("check");
    expect(item.sentences?.[0].source?.page).not.toBe(18);
  });

  it("removes circled note numbers only from prompts, preserving their anchors",()=>{
    const marked = "① "+quote;
    const result=cardQuestions(run,[{page:16,quote:marked},{page:18,quote:other}]);
    expect(result[0].question).not.toContain("①");
    expect(result[0].source.quote).toBe(marked);
  });

  it("chooses on-topic questions and keeps distinct text anchors on a shared page",()=>{
    const question="作者如何理解政治整合能力与组织韧性？";
    const result=cardQuestions(run,[{page:16,quote,question},
      {page:16,quote:other,question:"报刊传播与 RAG 算法有哪些关联？"}]);
    expect(result[0].question).toBe(question);
    expect(result[1].question).not.toContain("RAG");
    expect(result.map(r=>r.source.quote)).toEqual([quote,other,quote]);
    expect(new Set(result.map(r=>r.question)).size).toBe(3);
  });
});

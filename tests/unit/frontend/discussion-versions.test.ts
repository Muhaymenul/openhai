import { reportDisplayText } from "@/components/research/qa/paper-report";
import { describe, expect, it } from "vitest";
import type { ResearchRun } from "@/lib/research/types";
import {
  discussionGroups,
  localEvidence,
  reviewCounts,
  versionPreview,
} from "@/components/research/qa/discussion/versions";

function example(id: string, overrides: Partial<ResearchRun> = {}) {
  return {
    id,
    paperId: "paper",
    mode: "ask",
    status: "completed",
    question: "请解释中心概念",
    answer: "这是回答",
    createdAt: "2026-01-01T00:00:0" + id + "Z",
    contentRevision: "r1",
    ...overrides,
  } as ResearchRun;
}
describe("阅读记录与依据", () => {
  it("同题按时间排列，区分不同来源、不同问题和停止的记录", () => {
    const entries = [
      example("1"),
      example("2", { status: "cancelled" }),
      example("3"),
      example("4", { paperId: "other" }),
      example("5", { sourcePaperIds: ["paper", "other"] }),
      example("6", { question: "新问题" }),
      example("7", { mode: "graph" }),
    ];
    expect(
      discussionGroups(entries, "paper", "3").map((g) => g.map((r) => r.id)),
    ).toEqual([["6"], ["5"], ["3", "2", "1"]]);
    expect(entries[0].id).toBe("1");
    expect(versionPreview(entries[1], "paper", "r1")).toBe("");
    expect(discussionGroups([entries[0]], "paper", "1")).toEqual([]);
  });
  it("旧文档和被隐藏的段落不进入预览，逐句提醒与正文相同", () => {
    const report = example("1", {
      mode: "card",
      cardEvidence: {
        version: 3,
        quotes: 1,
        title: "测试",
        review: {
          status: "completed",
          items: [
            {
              index: 1,
              page: 1,
              heading: "研究思路",
              claim: "待查内容",
              verdict: "partial",
              reason: "部分匹配",
              sentences: [
                { status: "check", text: "待查内容", reason: "缺证据" },
              ],
            },
            {
              index: 2,
              page: 2,
              heading: "原文摘录 2",
              claim: "不可展示",
              verdict: "contradicted",
              reason: "相反",
            },
          ],
        },
      },
    });
    expect(reviewCounts(report)).toEqual({
      total: 2,
      passed: 0,
      flagged: 2,
      checks: 1,
    });
    expect(versionPreview(report, "paper", "r1")).toBe(
      "2 条待复核 · 1 句需核对",
    );
    expect(versionPreview(report, "paper", "r2")).toBe("历史记录，需重新核验");
  });
  it("段落结论和逐句定位分开，旧版本的引文计入需核对", () => {
    const report = example("1", {
      mode: "card",
      cardEvidence: {
        version: 3,
        title: "测试",
        quotes: 1,
        review: {
          status: "completed",
          items: [
            {
              index: 1,
              page: 2,
              heading: "研究问题",
              verdict: "supported",
              claim: "概括",
              reason: "模型已核验",
              sentences: [
                {
                  text: "概括",
                  status: "related",
                  reason: "已定位",
                  source: {
                    paperId: "paper",
                    page: 2,
                    quote: "旧版本原句",
                    contentRevision: "r0",
                  },
                },
              ],
            },
          ],
        },
      },
    });
    expect(reviewCounts(report)).toEqual({
      total: 1,
      passed: 1,
      flagged: 0,
      checks: 1,
    });
    expect(versionPreview(report, "paper", "r1")).toContain("1 句需核对");
  });
  it("只打开同一版论文的片段，同页不同原句可单独定位", () => {
    const run = example("1");
    const src = {
      paperId: "paper",
      contentRevision: "r1",
      page: 2,
      quote: "第一处",
    };
    expect(localEvidence(run, { ...src, url: "https://example.org" })).toEqual(
      src,
    );
    expect(localEvidence(run, { ...src, quote: "第二处" })?.quote).toBe(
      "第二处",
    );
    for (const patch of [
      { paperId: "other" },
      { contentRevision: "r2" },
      { quote: " " },
      { page: -1 },
    ])
      expect(localEvidence(run, { ...src, ...patch })).toBeUndefined();
  });
});

it.each(["analyze", "card"] as const)("only removes stacked footnotes from verified %s citation lines", mode=>{
  const body="参见《地方读者史》中①书信和②访谈资料。";
  const marked="⑧ ⑨ "+body;
  const answer=marked+"\n\n> "+marked+" [p.4]\n\n> ⑧ "+body+" [p.8]";
  const run=example("4",{mode,answer,cardEvidence:{version:3,quotes:2,title:"读者史"}});
  expect(reportDisplayText(run)).toBe(marked+"\n\n> "+body+" [p.4]\n\n> ⑧ "+body+" [p.8]");
  expect(run.answer).toBe(answer);
  expect(reportDisplayText({...run,mode:"ask"})).toBe(answer);
  expect(reportDisplayText({...run,cardEvidence:undefined})).toBe(answer);
  expect(reportDisplayText({...run,answer:answer+"\n> "+marked+" [p.5]"})).toContain("> "+marked);
});

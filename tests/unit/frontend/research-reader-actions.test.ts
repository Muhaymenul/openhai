import { describe, expect, it } from "vitest";
import type { ResearchPaper, ResearchRun } from "@/lib/research/types";
import { ResearchApiError } from "@/components/research/api";
import {
  canEditQuestion,
  findAcceptedSubmission,
  questionIssue,
  readerError,
  repeatSubmission,
} from "@/components/research/qa/reader-actions";

const paper = {
  id: "paper-a",
  title: "样本文献",
  contentRevision: "v2",
  pageCount: 4,
  textStatus: "ready",
} as ResearchPaper;
const related = { ...paper, id: "paper-b", contentRevision: "ref-1" };
const indirect = { ...paper, id: "paper-c" };
const sources = [paper.id, related.id, indirect.id];
const entry: ResearchRun = {
  id: "saved",
  paperId: paper.id,
  mode: "ask",
  question: "这段文字与另一篇的结论一致吗？",
  answer: "",
  status: "failed",
  answerStyle: "discussion",
  referenceConceptIds: ["concept-1"],
  createdAt: "2026-12-17",
  updatedAt: "2026-12-17",
  contentRevision: paper.contentRevision,
  sourcePaperIds: sources,
  selection: {
    page: 2,
    text: "原始选文",
    contentRevision: paper.contentRevision,
  },
  contextScope: JSON.stringify({
    policy: "explicit-source-scope-v6",
    sources,
    related: [related.id],
    relatedRevisions: [{ id: related.id, revision: related.contentRevision }],
  }),
};

describe("reader controls and recovery", () => {
  it("reports blank and oversized input without truncating a valid question", () => {
    expect(questionIssue("  \n\t ")).toContain("请输入");
    expect(questionIssue("字".repeat(30000))).toBe("");
    expect(questionIssue("字".repeat(30002))).toContain("删减 2");
  });

  it("repeats the saved selection, style and explicit sources only", () => {
    const value = repeatSubmission(entry, paper, [paper, related, indirect]);
    expect(value).toMatchObject({
      revision: "v2",
      request: {
        question: entry.question,
        answerStyle: entry.answerStyle,
        selection: entry.selection,
        referenceConceptIds: ["concept-1"],
        sourcePaperIds: [paper.id, related.id],
      },
    });
    expect(canEditQuestion(entry)).toBe(true);
    expect(canEditQuestion({ ...entry, mode: "card" })).toBe(false);
    expect(
      canEditQuestion({
        ...entry,
        learning: { task: "quiz", source: { kind: "paper" } },
      }),
    ).toBe(false);
  });

  it("rejects old, missing or changed sources", () => {
    const all = [paper, related, indirect];
    expect(
      repeatSubmission({ ...entry, contentRevision: "v1" }, paper, all),
    ).toMatch(/更新/);
    expect(
      repeatSubmission({ ...entry, contextScope: undefined }, paper, all),
    ).toMatch(/不完整/);
    expect(repeatSubmission(entry, paper, [paper])).toMatch(/不可用/);
    expect(
      repeatSubmission(entry, paper, [
        paper,
        { ...related, contentRevision: "ref-2" },
        indirect,
      ]),
    ).toMatch(/关联论文/);
  });

  it("recognizes only the new matching submission after a lost response", () => {
    const pending = repeatSubmission(entry, paper, [paper, related, indirect]);
    if (typeof pending === "string") throw new Error(pending);
    const existing = new Set([entry.id]);
    const matching = { ...entry, id: "new" };
    const wrong = [
      entry,
      { ...matching, contentRevision: "stale" },
      { ...matching, question: "其他问题" },
      { ...matching, selection: undefined },
      { ...matching, referenceConceptIds: [] },
      { ...matching, answerStyle: "grounded" as const },
      { ...matching, contextScope: JSON.stringify({ related: [] }) },
    ];
    expect(findAcceptedSubmission(pending, existing, wrong)).toBeUndefined();
    expect(
      findAcceptedSubmission(pending, existing, [...wrong, matching]),
    ).toEqual(matching);
  });

  it("explains common failures without exposing technical details", () => {
    expect(readerError(new TypeError("Failed to fetch"))).toMatch(/网络/);
    expect(readerError(new ResearchApiError("HTTP 401", 401))).toMatch(/登录/);
    expect(readerError("timeout")).toMatch(/等待回答超时/);
    expect(readerError("模型 500: token rejected")).not.toMatch(/500|token/);
    expect(readerError("原文版本已变化，请重新选择。")).toContain("原文版本");
  });
});

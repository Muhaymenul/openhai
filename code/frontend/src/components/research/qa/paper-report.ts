import { cardQuoteBody } from "@/lib/research/card-sentences";
import type {
  ResearchMode,
  ResearchRun,
  StartResearchRunInput,
} from "@/lib/research/types";

export function isPaperReport(mode: ResearchMode): mode is "card" | "analyze" {
  return mode === "card" || mode === "analyze";
}

export function reportRequest(
  paperId: string,
  mode: "card" | "analyze",
): Omit<StartResearchRunInput, "context"> {
  return {
    paperId,
    mode,
    answerStyle: "grounded",
    referenceConceptIds: [],
    question:
      mode === "card"
        ? "请生成一份有原文依据的结构化论文卡。"
        : "请梳理本文的研究方法或论证思路、主要依据与结论边界。",
  };
}

// Reports are single-paper products. A prior result or a streaming model
// fragment must never double as validated material for a new paper.
export function currentReport(
  run: ResearchRun,
  paperId: string,
  revision?: string,
) {
  return (
    isPaperReport(run.mode) &&
    run.status === "completed" &&
    run.paperId === paperId &&
    !!revision &&
    run.contentRevision === revision &&
    run.cardEvidence?.version === 3 &&
    run.cardEvidence.quotes > 0 &&
    !!run.answer.trim()
  );
}

export function reportAction(mode: "card" | "analyze", repeat: boolean) {
  if (mode === "card") return repeat ? "重新生成论文卡" : "生成结构化论文卡";
  return repeat ? "重新梳理研究方法" : "梳理研究方法与证据";
}

// Only the generated report's complete citation lines have this shape.
// This display projection leaves the saved Markdown, notes and prose intact.
export function reportDisplayText(run: ResearchRun) {
  if (!currentReport(run, run.paperId, run.contentRevision)) return run.answer;
  const citation = /^> ([^\r\n]+) (\[p\.[1-9]\d*\])(?=[ \t]*\r?$)/gm;
  if (Array.from(run.answer.matchAll(citation)).length !== run.cardEvidence?.quotes)
    return run.answer;
  return run.answer.replace(citation, (_, quote: string, page: string) =>
    "> " + cardQuoteBody(quote) + " " + page,
  );
}

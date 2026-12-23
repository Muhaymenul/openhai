import type { ResearchRun, SourceRef } from "@/lib/research/types";
import { currentReport, isPaperReport } from "../paper-report";

export function discussionGroups(
  runs: ResearchRun[],
  paper: string,
  current?: string,
) {
  const groups = new Map<string, ResearchRun[]>();
  for (const run of runs
    .filter((r) => r.paperId === paper && r.mode !== "graph")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const key = JSON.stringify([
      run.mode,
      run.contentRevision,
      run.question.trim(),
      run.answerStyle,
      run.sourcePaperIds,
      run.memoryContext?.projectId,
      run.contextScope,
      run.selection?.page,
      run.selection?.quote || run.selection?.text,
      run.learning,
      run.referenceConceptIds,
    ]);
    const versions = groups.get(key);
    if (versions) versions.push(run);
    else groups.set(key, [run]);
  }
  return [...groups.values()].filter(
    (group) => group.length > 1 || group[0].id !== current,
  );
}

export function reviewCounts(run: ResearchRun) {
  const review = run.cardEvidence?.review;
  if (review?.status !== "completed") return null;
  const total = review.items.length;
  const passed = review.items.filter(
    (item) => item.verdict === "supported",
  ).length;
  const checks = review.items.reduce(
    (sum, item) =>
      sum +
      (item.verdict === "contradicted" || item.heading.startsWith("原文摘录")
        ? 0
        : item.sentences?.filter(
              (s) => s.status === "check" || !localEvidence(run, s.source),
            ).length || 0),
    0,
  );
  return { total, passed, flagged: total - passed, checks };
}

export function versionPreview(
  run: ResearchRun,
  paper: string,
  revision: string,
) {
  if (run.status !== "completed") return "";
  if (isPaperReport(run.mode)) {
    if (!currentReport(run, paper, revision)) return "历史记录，需重新核验";
    const count = reviewCounts(run);
    const status = count
      ? count.flagged +
        " 条待复核" +
        (count.checks ? " · " + count.checks + " 句需核对" : "")
      : run.cardEvidence?.review?.local?.length
        ? "观点核验未完成 · " + run.cardEvidence.review.local.length + " 段待复核"
        : "观点核验未完成";
    const sample = run.cardEvidence?.review?.items.find(
      (item) =>
        item.verdict === "supported" && !item.heading.startsWith("原文摘录"),
    )?.claim;
    return status + (sample && count ? " · " + sample.slice(0, 40) : "");
  }
  if (run.learning?.task === "quiz")
    return (run.quizEvidence?.length ?? 0) + " 道题有原文依据";
  return run.answer
    .replace(/[#*>\s]+/gu, " ")
    .trim()
    .slice(0, 48);
}

export function localEvidence(
  run: ResearchRun,
  ref?: SourceRef,
): SourceRef | undefined {
  if (
    !ref?.page ||
    !Number.isInteger(ref.page) ||
    ref.page < 1 ||
    typeof ref.quote !== "string" ||
    !ref.quote.trim() ||
    ref.paperId !== run.paperId ||
    !run.contentRevision ||
    ref.contentRevision !== run.contentRevision
  )
    return;
  return {
    page: ref.page,
    quote: ref.quote,
    paperId: run.paperId,
    contentRevision: run.contentRevision,
  };
}

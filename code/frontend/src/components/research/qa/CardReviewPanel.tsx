import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { isPaperReport, reportAction } from "./paper-report";
import type { CardVerdict, ResearchRun, SourceRef } from "@/lib/research/types";
import s from "./card-review.module.css";

const labels: Record<CardVerdict, string> = {
  supported: "引文支持",
  partial: "仅部分支持",
  contradicted: "与原文矛盾",
  insufficient: "证据不足",
};

// Render historical text only on demand, without active links or save actions.
export function ArchivedReport({ run }: { run: ResearchRun }) {
  const [revealed, setRevealed] = useState(false);
  if (!isPaperReport(run.mode) || run.status !== "completed") return null;
  return (
    <div className={s.notice}>
      <p>
        这是历史记录，未通过当前版本的原文核验。请返回论文，点击“
        {reportAction(run.mode, true)}”获取新结果。
      </p>
      {run.answer && (
        <button
          type="button"
          aria-expanded={revealed}
          onClick={() => setRevealed(!revealed)}
        >
          {revealed ? "收起历史原文" : "仅查看未核验的历史记录"}
        </button>
      )}
      {revealed && <div className={s.history}>{run.answer}</div>}
    </div>
  );
}

export function CardReviewPanel({
  run,
  onOpenSource,
}: {
  run: ResearchRun;
  onOpenSource: (source: SourceRef) => void;
}) {
  if (
    !isPaperReport(run.mode) ||
    run.status !== "completed" ||
    run.cardEvidence?.version !== 3
  )
    return null;
  const review = run.cardEvidence.review;
  if (review?.status !== "completed")
    return (
      <p className={s.notice} role="status">
        已核对 {run.cardEvidence.quotes}{" "}
        条引文的原句和页码。观点核验未完成，可点击“
        {reportAction(run.mode, true)}”重试。
      </p>
    );
  const total = review.items.length;
  const passed = review.items.filter((i) => i.verdict === "supported").length;
  const flagged = total - passed;
  return (
    <details className={s.review} data-flagged={flagged > 0}>
      <summary>
        <ShieldCheck size={16} aria-hidden="true" />
        <strong>观点与引文一致性核验</strong>
        <span>
          {passed} / {total} 条获支持
          {flagged > 0 ? ` · ${flagged} 条待复核` : ""}
        </span>
      </summary>
      <div className={s.body}>
        <p>
          模型按原文判断每条观点的依据。
          {flagged > 0
            ? "请核对标有“待复核”的段落。与原文冲突或明显跑题的概括已隐藏。"
            : "建议结合上下文复查重要结论。"}
        </p>
        <ol>
          {review.items.map((item) => (
            <li key={item.index}>
              <div className={s.item}>
                <b>
                  {item.index}.{" "}
                  {item.heading}
                </b>
                <span data-warning={item.verdict !== "supported"}>
                  {labels[item.verdict]}
                </span>
                <button
                  type="button"
                  aria-label={`查看第 ${item.index} 条观点的原文，第 ${item.page} 页`}
                  onClick={() =>
                    onOpenSource({
                      paperId: run.paperId,
                      page: item.page,
                      contentRevision: run.contentRevision,
                    })
                  }
                >
                  第 {item.page} 页 ↗
                </button>
              </div>
              {item.verdict === "supported" && (
                <p className={s.claim}>{item.claim}</p>
              )}
              {item.originalPage !== undefined && (
                <p>
                  模型原标第 {item.originalPage} 页。已按唯一匹配的原句更正为第{" "}
                  {item.page} 页。
                </p>
              )}
              {item.verdict !== "contradicted" && !item.heading.startsWith("原文摘录") && <p>{item.reason}</p>}
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}

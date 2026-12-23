import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { isPaperReport, reportAction, reportDisplayText } from "./paper-report";
import { StudyMarkdown } from "../study/StudyMarkdown";
import { localEvidence, reviewCounts } from "./discussion/versions";
import type {
  CardReviewItem,
  CardVerdict,
  ResearchRun,
  SourceRef,
} from "@/lib/research/types";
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
  const counts = reviewCounts(run);
  if (review?.status === "unavailable" && review.local?.length) {
    return (
      <details className={s.review} data-flagged="true">
        <summary>
          <strong>逐句对照原文 · 观点核验未完成</strong>
          <span>{review.local.length} 段待复核</span>
        </summary>
        <div className={s.body}>
          <p>
            已核对 {run.cardEvidence.quotes} 处引文和页码。以下只按字词匹配原文，
            尚未判断原句是否支持概括。可点击“{reportAction(run.mode, true)}”重试。
          </p>
          <ol>
            {review.local.map((item) => (
              <li key={item.index}>
                <b>{item.index}. {item.heading}</b>
                <SentenceList item={item} run={run} onOpenSource={onOpenSource} />
              </li>
            ))}
          </ol>
        </div>
      </details>
    );
  }
  if (review?.status !== "completed" || !counts)
    return (
      <p className={s.notice} role="status">
        已核对 {run.cardEvidence.quotes}{" "}
        条引文的原句和页码。观点核验未完成，可点击“
        {reportAction(run.mode, true)}”重试。
      </p>
    );
  const { total, passed, flagged, checks } = counts;
  return (
    <details className={s.review} data-flagged={flagged > 0 || checks > 0}>
      <summary>
        <ShieldCheck size={16} aria-hidden="true" />
        <strong>观点与引文一致性核验</strong>
        <span>
          段落判断 · {passed} / {total} 条获支持
          {flagged > 0 ? ` · ${flagged} 条待复核` : ""}
          {checks > 0 && <span> · 逐句提醒 · {checks} 句需核对</span>}
        </span>
      </summary>
      <div className={s.body}>
        <p>
          段落判断由模型给出。逐句提醒单独列出缺少依据或仍需核对的句子。找到相关原句仅说明措辞或主题有关，仍需核对原意。
          {flagged > 0
            ? "请核对标有“待复核”的段落。与原文冲突或明显跑题的概括已隐藏。"
            : "建议结合上下文复查重要结论。"}
        </p>
        <ol>
          {review.items.map((item) => (
            <li key={item.index}>
              <div className={s.item}>
                <b>
                  {item.index}. {item.heading}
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
              <SentenceList item={item} run={run} onOpenSource={onOpenSource} />
              {item.verdict === "supported" && !item.sentences?.length && (
                <p className={s.claim}>{item.claim}</p>
              )}
              {item.originalPage !== undefined && (
                <p>
                  模型原标第 {item.originalPage} 页。已按唯一匹配的原句更正为第{" "}
                  {item.page} 页。
                </p>
              )}
              {item.verdict !== "contradicted" &&
                !item.heading.startsWith("原文摘录") && <p>{item.reason}</p>}
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}

const sentenceLabels = {
  exact: "原文匹配",
  related: "相关原句",
  check: "需核对",
};

function SentenceList({
  item,
  run,
  onOpenSource,
}: {
  item: Pick<CardReviewItem, "heading" | "sentences"> & { verdict?: CardVerdict };
  run: ResearchRun;
  onOpenSource: (source: SourceRef) => void;
}) {
  if (
    !item.sentences?.length ||
    item.verdict === "contradicted" ||
    item.heading.startsWith("原文摘录")
  )
    return null;
  return (
    <div className={s.sentences}>
      {item.sentences.map((sentence, i) => {
        const source = localEvidence(run, sentence.source);
        const status = source ? sentence.status : "check";
        return (
          <div key={i} data-check={status === "check"}>
            <p className={s.claim}>
              <strong>
                {i + 1} · {sentenceLabels[status]}
              </strong>{" "}
              {sentence.text}
            </p>
            <p>
              {!source && sentence.status !== "check"
                ? "未找到当前版本的有效原句，请核对原文。"
                : sentence.reason}
            </p>
            {source && (
              <button type="button" onClick={() => onOpenSource(source)}>
                第 {source.page} 页 ↗　{source.quote}
              </button>
            )}
            {sentence.corrections?.map((change, j) => {
              const original = localEvidence(run, change.source);
              return (
                original && (
                  <button
                    key={j}
                    type="button"
                    onClick={() => onOpenSource(original)}
                  >
                    已按第 {original.page} 页更正为“{change.after}” · 核对原句 ↗
                  </button>
                )
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// Keep the original Markdown intact for notes, excerpts and pre-upgrade history.
export function ReportBody({
  run,
  onOpenSource,
}: {
  run: ResearchRun;
  onOpenSource: (source: SourceRef) => void;
}) {
  const display = reportDisplayText(run);
  const at = display.lastIndexOf("\n## 三个自测问题\n");
  const questions = run.cardEvidence?.questions;
  if (
    run.mode !== "card" ||
    at < 0 ||
    questions?.length !== 3 ||
    questions.some((q) => !localEvidence(run, q.source))
  ) {
    return <StudyMarkdown content={display} highlightCode />;
  }
  return (
    <>
      <StudyMarkdown content={display.slice(0, at)} highlightCode />
      <section className={s.questions}>
        <h2>三个自测问题</h2>
        <ol>
          {questions.map(({ question, source }, i) => (
            <li key={i}>
              {question}{" "}
              <button
                type="button"
                aria-label={
                  "核对第 " + (i + 1) + " 题原句，第 " + source.page + " 页"
                }
                onClick={() => onOpenSource(localEvidence(run, source)!)}
              >
                第 {source.page} 页 · 核对原句 ↗
              </button>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

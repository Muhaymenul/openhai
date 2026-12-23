"use client";
import type {
  AnswerStyle,
  ResearchMode,
  ResearchRun,
  ResearchPaper,
  ResearchSelection,
} from "@/lib/research/types";
import { AccountMenu } from "../account/AccountGate";
import { ArrowUpRight, BookOpen, FileText, ListChecks } from "lucide-react";
import styles from "../styles";
import controls from "./sources.module.css";
import { currentReport, reportAction } from "../qa/paper-report";

export function ReadingControls({
  paper,
  papers,
  selectedIds,
  onSelection,
  active,
  empty,
  run,
  hasCard,
  hasAnalysis,
  textLength,
  answerStyle = "grounded",
  selection,
  onRun,
  onQuiz,
  needsModel,
  onReadNotes,
}: {
  paper: ResearchPaper;
  papers: ResearchPaper[];
  selectedIds: string[];
  onSelection(ids: string[]): void;
  active: boolean;
  empty: boolean;
  run?: ResearchRun | null;
  hasCard: boolean;
  hasAnalysis: boolean;
  textLength: number;
  answerStyle?: AnswerStyle;
  selection?: ResearchSelection | null;
  onQuiz(): void;
  needsModel: boolean;
  onReadNotes(): void;
  onRun(mode: ResearchMode, prompt?: string): void;
}) {
  const compact = !empty || !!selection;
  const scope =
    "仅使用当前论文。生成后核对原文和页码，并调用模型复核观点。若概括未写完整，最多重写一次，可能额外调用一次模型。";
  return (
    <>
      <details className={controls.sources} data-research-source-selector>
        <summary>
          提问来源 <strong>{selectedIds.length} 篇论文</strong>
        </summary>
        <div className={controls.options}>
          {[paper, ...papers.filter((item) => item.id !== paper.id)].map(
            (item) => (
              <label key={item.id}>
                <input
                  type="checkbox"
                  checked={selectedIds.includes(item.id)}
                  disabled={
                    active ||
                    item.id === paper.id ||
                    (!selectedIds.includes(item.id) && selectedIds.length >= 4)
                  }
                  onChange={(event) =>
                    onSelection(
                      event.target.checked
                        ? [...selectedIds, item.id]
                        : selectedIds.filter((id) => id !== item.id),
                    )
                  }
                />
                <span>
                  {item.title}
                  {item.id === paper.id && <small>当前论文</small>}
                </span>
              </label>
            ),
          )}
          <p>提问最多选择 4 篇。论文卡、研究方法与学习笔记只使用当前论文。</p>
          {answerStyle === "grounded" && textLength > 100000 && (
            <p>
              仅依据原文提问时，正文最多提供前 10 万字符。后续内容可选中后提问。
            </p>
          )}
          {selectedIds.length > 1 && (
            <button
              type="button"
              onClick={() => onSelection([paper.id])}
              disabled={active}
            >
              仅当前论文
            </button>
          )}
        </div>
      </details>
      {empty && selection && (
        <div className={styles.aiWelcome}>
          <div className={styles.promptCards}>
            <button
              type="button"
              disabled={active}
              onClick={() => onRun("ask", "请解释这段选文的含义。")}
            >
              <FileText size={18} />
              <span>
                <strong>解释这段选文</strong>
              </span>
              <ArrowUpRight size={14} />
            </button>
            <button
              type="button"
              disabled={active}
              onClick={() =>
                onRun(
                  "ask",
                  answerStyle === "discussion"
                    ? "请换一个易懂的例子解释这段选文。"
                    : "请核对这段选文的证据和结论边界。",
                )
              }
            >
              <BookOpen size={18} />
              <span>
                <strong>
                  {answerStyle === "discussion"
                    ? "换个例子理解"
                    : "核对这段的证据"}
                </strong>
              </span>
              <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
      )}
      <div
        className={compact ? controls.cardAction : styles.aiWelcome}
        role="group"
        aria-label="当前论文分析"
      >
        {needsModel && (
          <div className={controls.setup} role="status">
            <strong>尚未设置个人模型</strong>
            <p>
              生成论文卡、方法总结和自测题前，请先配置模型。仍可阅读原文和做笔记。
            </p>
            <div>
              <AccountMenu variant="settings" />
              <button type="button" onClick={onReadNotes}>
                先写笔记
              </button>
            </div>
          </div>
        )}
        <div className={compact ? controls.reportButtons : styles.promptCards}>
          {(["card", "analyze"] as const).map((mode) => {
            const Icon = mode === "card" ? FileText : BookOpen;
            const label = reportAction(
              mode,
              mode === "card" ? hasCard : hasAnalysis,
            );
            return (
              <button
                key={mode}
                type="button"
                className={compact ? styles.secondaryButton : undefined}
                disabled={active || needsModel}
                title={
                  needsModel
                    ? "请先设置个人模型"
                    : `《${paper.title}》 · ${scope}`
                }
                onClick={() => onRun(mode)}
              >
                <Icon size={compact ? 14 : 18} />
                {compact ? (
                  label
                ) : (
                  <span>
                    <strong>{label}</strong>
                  </span>
                )}
                {!compact && <ArrowUpRight size={14} />}
              </button>
            );
          })}
          <button
            type="button"
            className={compact ? styles.secondaryButton : undefined}
            disabled={active}
            onClick={onQuiz}
            title={`从《${paper.title}》选择材料和题数`}
            aria-haspopup="dialog"
          >
            <ListChecks size={compact ? 14 : 18} />
            {compact ? (
              "生成自测题"
            ) : (
              <span>
                <strong>生成自测题</strong>
              </span>
            )}
            {!compact && <ArrowUpRight size={14} />}
          </button>
        </div>
        <small className={controls.scope}>{scope}</small>
        {run && currentReport(run, paper.id, paper.contentRevision) && (
          <span>
            已核对题名和 {run.cardEvidence?.quotes} 条逐页引文
            {run.contextSummary?.truncated ? " · 基于原文节选" : ""}
          </span>
        )}
      </div>
    </>
  );
}

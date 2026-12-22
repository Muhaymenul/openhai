import { useId, useState, type ReactNode, type RefObject } from "react";
import { QuestionNotice } from "./QuestionNotice";
import { questionPolicy } from "@/lib/research/question-policy";
import { questionIssue, QUESTION_LIMIT } from "./reader-actions";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Send,
  Square,
  X,
} from "lucide-react";
import type { ResearchSelection } from "@/lib/research/types";
import styles from "../styles";
import local from "./question.module.css";

export function ReaderQuestionComposer({
  selection,
  question,
  inputRef,
  active,
  stopping,
  collapseOn,
  progress,
  sources,
  status,
  available,
  controls,
  onQuestion,
  onClearSelection,
  onSend,
  onStop,
  onFocus,
}: {
  selection: ResearchSelection | null;
  question: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  active: boolean;
  stopping: boolean;
  collapseOn?: string;
  progress?: ReactNode;
  sources: number;
  status: string;
  available: boolean;
  controls?: ReactNode;
  onQuestion(value: string): void;
  onClearSelection(): void;
  onSend(): void;
  onStop(): void;
  onFocus?(): void;
}) {
  const [attempted, setAttempted] = useState(false);
  const [expandedId, setExpandedId] = useState<string>();
  const compact = !!collapseOn && !question && expandedId !== collapseOn;
  const messageId = useId();
  const issue =
    attempted || question.length > QUESTION_LIMIT
      ? questionIssue(question)
      : "";
  const check = questionPolicy(question, selection);
  const blocked = check.blocked;
  const noticeId = useId();
  function replaceDraft(value: string) {
    setAttempted(false);
    onQuestion(value);
    inputRef.current?.focus();
  }
  function submit() {
    if (active) return;
    if (questionIssue(question) || blocked) {
      setAttempted(true);
      inputRef.current?.focus();
      return;
    }
    setAttempted(false);
    onSend();
  }
  return (
    <div
      className={styles.aiComposer + " " + local.composer}
      data-compact={compact}
      data-blocked={blocked}
    >
      {progress}
      {collapseOn && !question && (
        <button
          type="button"
          className={local.toggle}
          aria-expanded={!compact}
          onClick={() => {
            setExpandedId(compact ? collapseOn : undefined);
            if (compact) inputRef.current?.focus();
          }}
        >
          {compact ? (
            <>
              <ChevronUp size={14} />
              展开提问
            </>
          ) : (
            <>
              <ChevronDown size={14} />
              收起提问
            </>
          )}
        </button>
      )}
      <section className={local.settings}>
        {controls}
        <div className={local.scope} aria-label="本次提问范围">
          <BookOpen size={12} />
          <strong>
            {selection ? `选文 · 第 ${selection.page} 页` : `${sources} 篇论文`}
          </strong>
          {selection && (
            <>
              <span title={selection.text ?? selection.quote}>
                {(selection.text ?? selection.quote ?? "").slice(0, 45)}
              </span>
              <button onClick={onClearSelection} aria-label="移除选文上下文">
                <X size={12} />
              </button>
            </>
          )}
        </div>
        <QuestionNotice
          question={question}
          noticeId={noticeId}
          check={check}
          onQuestion={replaceDraft}
        />
      </section>
      <textarea
        data-research-question
        ref={inputRef}
        aria-invalid={!!issue || blocked}
        aria-describedby={
          [issue && messageId, check.level !== "info" && noticeId]
            .filter(Boolean)
            .join(" ") || undefined
        }
        aria-label="向阅读助手提问"
        placeholder={selection ? "针对这段选文提问…" : "向论文提问…"}
        value={question}
        onFocus={() => {
          setExpandedId(collapseOn);
          onFocus?.();
        }}
        onPointerDownCapture={onFocus}
        onChange={(event) => {
          setAttempted(false);
          onQuestion(event.target.value);
        }}
        rows={3}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing &&
            event.nativeEvent.keyCode !== 229
          ) {
            event.preventDefault();
            submit();
          }
        }}
      />
      {issue ? (
        <small id={messageId} className={local.warning} role="alert">
          {issue}
        </small>
      ) : status && !blocked ? (
        <small
          className={available ? local.status : local.warning}
          role="status"
        >
          {status}
          {question.length >= 28000
            ? " · " + question.length + " / " + QUESTION_LIMIT
            : ""}
        </small>
      ) : null}
      <div className={local.footer}>
        {!active && !question.trim() && !blocked ? (
          <button
            type="button"
            className={local.example}
            onClick={() =>
              replaceDraft(
                selection
                  ? "这段选文在全文的论证中起什么作用？请结合原文解释。"
                  : sources > 1
                    ? "这些论文的研究问题和主要结论有何异同？请分别标明来源。"
                    : "作者的核心观点是什么？请列出依据，并标明原文页码。",
              )
            }
          >
            填入示例问题
          </button>
        ) : (
          <span>Enter 发送 · Shift + Enter 换行</span>
        )}
        {active ? (
          <button
            type="button"
            className={styles.stopButton}
            onClick={onStop}
            disabled={stopping}
          >
            <Square size={11} />
            {stopping ? "正在停止…" : "停止"}
          </button>
        ) : (
          <button
            className={styles.sendButton}
            type="button"
            onClick={submit}
            disabled={blocked || question.length > QUESTION_LIMIT}
            title={blocked ? "请先修改问题或选文" : "发送问题"}
            aria-label="发送问题"
          >
            <Send size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

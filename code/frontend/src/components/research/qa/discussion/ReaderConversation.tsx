import type { ResearchRun } from "@/lib/research/types";
import { runContextMetadata } from "../run-context";
import styles from "./discussion.module.css";
import { displayDate, runLabels } from "../../api";
import workspace from "../../styles";
import { MessageSquare, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { canEditQuestion } from "../reader-actions";
import { discussionGroups, versionPreview } from "./versions";
import { isPaperReport } from "../paper-report";

export function RunActions({
  run,
  active,
  onEdit,
  onRepeat,
  onDelete,
  onClear,
}: {
  run: ResearchRun | null;
  active: boolean;
  onEdit(): void;
  onRepeat(): void;
  onDelete(): void;
  onClear(): void;
}) {
  return (
    <div
      className={styles.actions}
      data-discussion-actions
      tabIndex={-1}
      role="group"
      aria-label="管理本篇对话"
    >
      {run && canEditQuestion(run) && (
        <button type="button" disabled={active} onClick={onEdit}>
          <Pencil size={13} />
          编辑问题
        </button>
      )}
      {run && !isPaperReport(run.mode) && (
        <button type="button" disabled={active} onClick={onRepeat}>
          <RotateCcw size={13} />
          {run.status === "completed" ? "重新生成" : "重试"}
        </button>
      )}
      <details className={styles.manage} key={run?.id}>
        <summary>删除与清空</summary>
        <div>
          {run && (
            <button type="button" disabled={active} onClick={onDelete}>
              <Trash2 size={14} /> 删除本条
            </button>
          )}
          <button
            type="button"
            data-clear-discussion
            disabled={active}
            onClick={onClear}
          >
            清空对话
          </button>
        </div>
      </details>
    </div>
  );
}

export function WaitingStatus({
  starting,
  stopping,
}: {
  starting: boolean;
  stopping: boolean;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <small className={styles.waiting} role="status">
      {stopping
        ? "正在请求停止，请稍候…"
        : slow
          ? "仍在处理，回答会显示在上方。你可以随时停止。"
          : starting
            ? "正在发送，请勿重复提交…"
            : "正在生成回答…"}
    </small>
  );
}

export function RecentDiscussions({
  runs,
  paperId,
  revision,
  currentRunId,
  active,
  onOpen,
}: {
  runs: ResearchRun[];
  paperId: string;
  revision: string;
  currentRunId?: string;
  active: boolean;
  onOpen(run: ResearchRun): void;
}) {
  const [expanded, setExpanded] = useState(false);
  const recent = discussionGroups(runs, paperId, currentRunId);
  if (!recent.length) return null;
  function version(entry: ResearchRun, number: number) {
    const stamp = new Date(entry.createdAt);
    const time = Number.isNaN(stamp.valueOf())
      ? ""
      : stamp.toLocaleTimeString("zh-CN", {
          hour12: false,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });
    const preview = versionPreview(entry, paperId, revision);
    return (
      <button
        key={entry.id}
        type="button"
        className={styles.entry}
        aria-current={entry.id === currentRunId ? "true" : undefined}
        disabled={active || entry.id === currentRunId}
        onClick={() => onOpen(entry)}
      >
        <span>
          <MessageSquare size={14} aria-hidden="true" />{" "}
          {isPaperReport(entry.mode)
            ? entry.mode === "card"
              ? "论文卡"
              : "研究方法与证据"
            : runContextMetadata(entry).question.slice(0, 75)}
        </span>
        <small>
          {entry.id === currentRunId ? "正在查看 · " : ""}第 {number} 次 ·{" "}
          {displayDate(entry.createdAt)} {time} ·{" "}
          {entry.status === "cancelled" ? "已停止" : runLabels[entry.status]}
        </small>
        {preview && <small>{preview}</small>}
      </button>
    );
  }
  return (
    <div className={workspace.recentDiscussions + " " + styles.recent}>
      <h4>近期讨论</h4>
      {(expanded ? recent : recent.slice(0, 4)).map((group) => (
        <div key={group[group.length - 1].id} className={styles.versions}>
          {version(group[0], group.length)}
          {group.length > 1 && (
            <details>
              <summary>同题的其他版本（{group.length - 1}）</summary>
              {group
                .slice(1)
                .map((entry, i) => version(entry, group.length - i - 1))}
            </details>
          )}
        </div>
      ))}
      {recent.length > 4 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "收起历史" : "展开更多历史（" + recent.length + " 组）"}
        </button>
      )}
    </div>
  );
}

export function ReaderConversation({
  run,
  history,
  active,
  onOpen,
}: {
  run: ResearchRun;
  history: ResearchRun[];
  active: boolean;
  onOpen(run: ResearchRun): void;
}) {
  if (run.mode !== "ask" || !run.sessionId || run.answerStyle !== "discussion")
    return null;
  const previous = history
    .filter(
      (item) =>
        item.mode === "ask" &&
        item.paperId === run.paperId &&
        item.sessionId === run.sessionId &&
        item.id !== run.id &&
        item.createdAt < run.createdAt,
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!previous.length) return null;
  return (
    <details className={styles.history}>
      <summary>这段讨论的前文 · {previous.length} 次</summary>
      <div>
        {previous.map((entry) => (
          <article key={entry.id}>
            <p>{runContextMetadata(entry).question}</p>
            <p>{entry.answer.slice(0, 450)}</p>
            <button
              type="button"
              disabled={active}
              onClick={() => onOpen(entry)}
            >
              查看这次回答
            </button>
          </article>
        ))}
      </div>
    </details>
  );
}

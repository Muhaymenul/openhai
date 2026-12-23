"use client";
import { useState } from "react";
import { BookOpen, Highlighter, NotebookPen, Sparkles } from "lucide-react";
import { ReaderTextSize, type ReaderTextScale } from "../study/ReaderTextSize";
import styles from "../styles";

export function ReaderQuote({ quote }: { quote?: string }) {
  const [expanded, setExpanded] = useState(false);
  return quote ? (
    <div className={styles.jumpQuote}>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <BookOpen size={14} aria-hidden="true" />
        来源摘录 · {expanded ? "收起" : "展开全文"}
      </button>
      <span tabIndex={expanded ? 0 : undefined}>{quote}</span>
    </div>
  ) : null;
}

export function ReaderSidebarTabs({
  tab,
  onTab,
  notes,
  size,
  onSize,
}: {
  tab: "ai" | "notes" | "annotations";
  onTab(tab: "ai" | "notes" | "annotations"): void;
  notes: number;
  size: ReaderTextScale;
  onSize(size: ReaderTextScale): void;
}) {
  return (
    <div className={styles.readerTabs}>
      <button
        data-reader-assistant
        aria-pressed={tab === "ai"}
        className={tab === "ai" ? styles.readerTabActive : ""}
        onClick={() => onTab("ai")}
      >
        <Sparkles size={15} />
        阅读助手
      </button>
      <button
        aria-pressed={tab === "notes"}
        className={tab === "notes" ? styles.readerTabActive : ""}
        onClick={() => onTab("notes")}
      >
        <NotebookPen size={15} />
        笔记<span>{notes}</span>
      </button>
      <button
        aria-pressed={tab === "annotations"}
        className={tab === "annotations" ? styles.readerTabActive : ""}
        onClick={() => onTab("annotations")}
      >
        <Highlighter size={15} />
        批注
      </button>
      <ReaderTextSize size={size} onChange={onSize} />
    </div>
  );
}

"use client";
import type {
  GraphNode,
  ResearchGraph,
  ResearchNote,
  ResearchPaper,
} from "@/lib/research/types";
import { ArrowRight, Plus, Search, Settings } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import { AccountMenu } from "../account/AccountGate";
import { FloatingGallery } from "./FloatingGallery";
import { HomeSearch } from "./HomeSearch";
import { recentReadingPaper } from "./recent-paper";
import styles from "./home.module.css";

const DiscoveryJournal = dynamic(
  () => import("./DiscoveryJournal").then((module) => module.DiscoveryJournal),
  { ssr: false },
);

const destinations = [
  { id: "library", label: "文献库" },
  { id: "notes", label: "研究笔记" },
  { id: "graph", label: "知识图谱" },
  { id: "synthesis", label: "跨文献研究" },
] as const;

const compactKey = "openhai.compactHome";
function readCompact() {
  try {
    return localStorage.getItem(compactKey) === "1";
  } catch {
    return false;
  }
}
function listenCompact(refresh: () => void) {
  window.addEventListener("storage", refresh);
  return () => window.removeEventListener("storage", refresh);
}

export function ResearchHome({
  importedId,
  papers,
  onNavigate,
  onOpen,
  onUpload,
  onSettings,
}: {
  importedId?: string;
  papers: ResearchPaper[];
  notes?: ResearchNote[];
  graph?: ResearchGraph;
  onNavigate(view: "library" | "notes" | "graph" | "synthesis"): void;
  onOpen(paper: ResearchPaper): void;
  onOpenNote?(note: ResearchNote): void;
  onOpenGraph?(node?: GraphNode): void;
  onUpload(): void;
  onSettings(): void;
}) {
  const recent = recentReadingPaper(papers);
  const imported = papers.find(
    (paper) => paper.id === importedId && !paper.trashedAt,
  );
  const first = imported ?? recent ?? papers.find((paper) => !paper.trashedAt);
  const action = imported
    ? "阅读刚导入的论文"
    : recent
      ? "继续阅读"
      : "开始阅读";
  const savedCompact = useSyncExternalStore(
    listenCompact,
    readCompact,
    () => false,
  );
  const [choice, setChoice] = useState<boolean | null>(null);
  const compact = choice ?? savedCompact;
  function toggleGallery() {
    setChoice(!compact);
    try {
      localStorage.setItem(compactKey, compact ? "0" : "1");
    } catch {
      // Keep the change for this view.
    }
  }
  const [searchOpen, setSearchOpen] = useState(false);
  const [discoveryOpen, setDiscoveryOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "k" &&
        !event.defaultPrevented &&
        !document.querySelector('dialog[open], [role="dialog"]')
      ) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <div className={styles.home} data-research-home data-compact={compact}>
        <header className={styles.header}>
          <div className={styles.brand} aria-label="教研阅记">
            <Image
              src="/vendor/research-cover/brand.webp"
              width={40}
              height={44}
              sizes="40px"
              alt=""
            />
            <span>教研阅记</span>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.search}
              onClick={() => setSearchOpen(true)}
              aria-label="搜索文献库论文"
              title="搜索论文（Ctrl / ⌘ K）"
              aria-haspopup="dialog"
            >
              <Search size={20} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button type="button" className={styles.upload} onClick={onUpload}>
              <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
              导入论文
            </button>
            <button
              type="button"
              className={styles.search}
              onClick={onSettings}
              aria-label="打开工作区设置"
              title="工作区设置"
            >
              <Settings size={19} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <AccountMenu />
          </div>
        </header>
        <main className={styles.hero} aria-labelledby="research-home-title">
          {!compact && (
            <FloatingGallery suspended={searchOpen || discoveryOpen} />
          )}
          <div className={styles.content}>
            <div>
              <h1 id="research-home-title" className={styles.title}>
                <span>让阅读，</span>
                <span>通向发现。</span>
              </h1>
              <p className={styles.guide}>
                {compact && first
                  ? first.title +
                    (first.lastReadPage > 0
                      ? " · 第 " + first.lastReadPage + " 页"
                      : "")
                  : "打开论文，向阅读助手提问，点引用核对原文。"}
              </p>
              <button
                type="button"
                className={styles.compact}
                onClick={toggleGallery}
                aria-expanded={!compact}
              >
                {compact ? "展开首页画廊" : "收起画廊，使用紧凑首页"}
              </button>
            </div>
            {first ? (
              <button
                type="button"
                className={styles.resume}
                onClick={() => onOpen(first)}
                title={first.title}
                aria-label={action + "：" + first.title}
              >
                {action}
                <ArrowRight size={21} strokeWidth={1.5} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className={styles.resume}
                onClick={() => onNavigate("library")}
              >
                去文献库看示例
                <ArrowRight size={19} strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
          </div>
        </main>
        <button
          type="button"
          className={styles.discoveryEntry}
          onClick={() => setDiscoveryOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={discoveryOpen}
        >
          <span className={styles.discoveryLabel}>教育研究速递</span>
          <span className={styles.discoveryHint}>期刊新文献 · 摘要导读</span>
          <span className={styles.discoveryAction}>
            浏览新文献
            <ArrowRight size={17} strokeWidth={1.5} aria-hidden="true" />
          </span>
        </button>
        <nav className={styles.destinations} aria-label="研究工作区">
          {destinations.map((destination) => (
            <button
              key={destination.id}
              type="button"
              onClick={() => onNavigate(destination.id)}
            >
              <span>{destination.label}</span>
              <ArrowRight
                className={styles.destinationArrow}
                strokeWidth={1.5}
                aria-hidden="true"
              />
            </button>
          ))}
        </nav>
      </div>
      {discoveryOpen ? (
        <DiscoveryJournal
          onClose={() => setDiscoveryOpen(false)}
          onUpload={onUpload}
        />
      ) : null}
      {searchOpen ? (
        <HomeSearch
          papers={papers}
          onOpen={onOpen}
          onClose={() => setSearchOpen(false)}
        />
      ) : null}
    </>
  );
}

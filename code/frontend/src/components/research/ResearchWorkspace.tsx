"use client";

import type { ResearchNote, SourceRef } from "@/lib/research/types";
import {
  ArrowRight,
  ArrowUpRight,
  CircleAlert,
  GraduationCap,
  Brain,
  Library,
  Menu,
  Network,
  NotebookPen,
  BookOpenText,
  Plus,
  RefreshCw,
  Search,
  Settings,
  CircleHelp,
  ListChecks,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  errorText,
  isRunActive,
  patchJson,
  researchApi,
  WORKSPACE_CHANGE_KEY,
  type WorkspaceSnapshot,
} from "./api";
import { ResearchGraph } from "./ResearchGraph";
import { AccountMenu } from "./account/AccountGate";
import { ResearchSynthesis } from "./synthesis/ResearchSynthesis";
import { ResearchMemory } from "./memory/ResearchMemory";
import { ResearchKnowledge } from "./ResearchKnowledge";
import { ResearchNotes } from "./ResearchNotes";
import { ResearchReader, type ReaderJump } from "./ResearchReader";
import { EmptyState, Loading, Toast } from "./ResearchUi";
import styles from "./styles";

import { LibraryView, UploadModal } from "./ResearchLibrary";
import { SearchView, TasksSettings } from "./ResearchTools";
import { ResearchHelp } from "./help/ResearchHelp";
import { PrintPaperHeading } from "./reader-layout/PrintPaperHeading";
import { revealMobileAssistant } from "./reader-layout/ResizableReader";
import { ReaderTitle } from "./reader-layout/ReaderTitle";
import { ResearchHome } from "./home/ResearchHome";
import { ReviewWorkspace } from "./review/ReviewWorkspace";
import { parseReviewMarkdown, reviewFromNote } from "./learning/review-actions";

type View =
  | "home"
  | "library"
  | "reader"
  | "notes"
  | "review"
  | "education"
  | "search"
  | "memory"
  | "graph"
  | "synthesis"
  | "tasks"
  | "settings"
  | "help";
const NAV = [
  { id: "library", label: "文献库", icon: Library },
  { id: "notes", label: "研究笔记", icon: NotebookPen },
  { id: "memory", label: "研究记忆", icon: Brain },
  { id: "review", label: "学习复习", icon: ListChecks },
  { id: "education", label: "教育概念库", icon: GraduationCap },
  { id: "search", label: "个人检索", icon: Search },
  { id: "graph", label: "知识图谱", icon: Network },
  { id: "synthesis", label: "跨文献研究", icon: BookOpenText },
] as const;
const EMPTY: WorkspaceSnapshot = {
  papers: [],
  notes: [],
  knowledge: [],
  graph: { nodes: [], edges: [], version: 1 },
  history: [],
};

export function ResearchWorkspace() {
  const [data, setData] = useState<WorkspaceSnapshot | null>(null);
  const [loadError, setLoadError] = useState("");
  const [view, setView] = useState<View>("home");
  const [paperId, setPaperId] = useState("");
  const [jump, setJump] = useState<ReaderJump | null>(null);
  const [noteTarget, setNoteTarget] = useState<{
    id: string;
    nonce: number;
  } | null>(null);
  const [reviewTarget, setReviewTarget] = useState<{
    deckId?: string;
    paperId?: string;
    nonce: number;
  }>({ nonce: 0 });
  const navigationNonce = useRef(0);
  const [returnPosition, setReturnPosition] = useState<{
    paperId: string;
    page: number;
  } | null>(null);
  const [topic, setTopic] = useState("全部文献");
  const [search, setSearch] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [importedId, setImportedId] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const mainRegion = useRef<HTMLElement>(null);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const sideNav = useRef<HTMLElement>(null);
  const closeNavigation = useCallback(() => {
    setMenuOpen(false);
    requestAnimationFrame(() => mobileToggle.current?.focus());
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const narrow = window.matchMedia("(max-width: 1020px)");
    const sync = () => {
      if (!narrow.matches) setMenuOpen(false);
    };
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        closeNavigation();
      }
    };
    sideNav.current?.querySelector("button")?.focus();
    narrow.addEventListener("change", sync);
    document.addEventListener("keydown", dismiss);
    return () => {
      narrow.removeEventListener("change", sync);
      document.removeEventListener("keydown", dismiss);
    };
  }, [menuOpen, closeNavigation]);

  function focusQuestion() {
    revealMobileAssistant();
    const reader = mainRegion.current;
    if (!reader?.querySelector("[data-research-question]")) {
      reader
        ?.querySelector<HTMLButtonElement>("[data-reader-assistant]")
        ?.click();
    }
    requestAnimationFrame(() => {
      const input = reader?.querySelector<HTMLTextAreaElement>(
        "[data-research-question]",
      );
      if (input && !input.disabled) input.focus();
      else
        reader
          ?.querySelector<HTMLButtonElement>("[data-reader-assistant]")
          ?.focus();
    });
  }
  const refreshEpoch = useRef(0);
  useEffect(() => {
    mainRegion.current?.scrollTo({ top: 0 });
    if (!document.querySelector('[role="dialog"][aria-modal="true"]')) {
      mainRegion.current?.focus({ preventScroll: true });
    }
  }, [view, paperId]);
  const snapshot = data ?? EMPTY;
  const activePaper = snapshot.papers.find((paper) => paper.id === paperId);
  const notify = useCallback(
    (message: string, error = false) => setToast({ message, error }),
    [],
  );
  const closeToast = useCallback(() => setToast(null), []);
  const refresh = useCallback(async () => {
    const epoch = ++refreshEpoch.current;
    try {
      const result = await researchApi<WorkspaceSnapshot>();
      if (epoch !== refreshEpoch.current) return;
      setData({ ...EMPTY, ...result });
      setLoadError("");
    } catch (error) {
      if (epoch === refreshEpoch.current) throw error;
    }
  }, []);
  useEffect(() => {
    const epochState = refreshEpoch;
    queueMicrotask(() => {
      void refresh().catch((error: unknown) => setLoadError(errorText(error)));
    });
    // Focus and visibilitychange often arrive as a pair. Coalesce these
    // background reads without delaying explicit refreshes after a mutation.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible")
        timer = setTimeout(() => void refresh().catch(() => undefined), 150);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === WORKSPACE_CHANGE_KEY) sync();
    };
    window.addEventListener("focus", sync);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("storage", onStorage);
    return () => {
      clearTimeout(timer);
      epochState.current++;
      window.removeEventListener("focus", sync);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);
  useEffect(() => {
    const hydrateLocation = () => {
      const params = new URLSearchParams(window.location.search);
      const initialView = params.get("view");
      if (
        initialView &&
        [
          "home",
          "library",
          "reader",
          "notes",
          "review",
          "education",
          "search",
          "graph",
          "synthesis",
          "memory",
          "tasks",
          "settings",
          "help",
        ].includes(initialView)
      )
        setView(initialView as View);
      if (initialView === "notes") {
        const initialNoteId = params.get("noteId");
        setNoteTarget(
          initialNoteId
            ? { id: initialNoteId, nonce: ++navigationNonce.current }
            : null,
        );
      }
      if (initialView === "review") {
        setReviewTarget({
          deckId: params.get("deckId") || undefined,
          paperId: params.get("reviewPaperId") || undefined,
          nonce: ++navigationNonce.current,
        });
      }
      const initialPaper = params.get("paperId") ?? params.get("paper");
      if (initialPaper) {
        setPaperId(initialPaper);
        setView("reader");
        const page = Number(params.get("page"));
        if (Number.isInteger(page) && page > 0)
          setJump({ page, nonce: Date.now() });
      }
      if (params.get("q")) setSearch(params.get("q") ?? "");
    };
    queueMicrotask(hydrateLocation);
    window.addEventListener("popstate", hydrateLocation);
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        if (
          event.defaultPrevented ||
          !searchInput.current ||
          document.querySelector('[role="dialog"][aria-modal="true"]')
        )
          return;
        event.preventDefault();
        searchInput.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", hydrateLocation);
    };
  }, []);
  const navigate = useCallback(
    (next: View) => {
      // Capture the visible page before unmounting the reader. The last
      // citation may differ after manual scrolling or a rapid settings jump.
      if (view === "reader" && (next === "settings" || next === "tasks")) {
        const page = Number(
          mainRegion.current?.querySelector<HTMLElement>(
            '[data-pdf-ready="true"][data-pdf-page]',
          )?.dataset.pdfPage,
        );
        setReturnPosition(
          Number.isInteger(page) && page > 0 ? { paperId, page } : null,
        );
      } else if (next !== "settings" && next !== "tasks") {
        setReturnPosition(null);
      }
      if (next === "notes") setNoteTarget(null);
      if (next === "review")
        setReviewTarget({ nonce: ++navigationNonce.current });
      setView(next);
      setMenuOpen(false);
      window.history.replaceState(null, "", "/workspace?view=" + next);
      // Annotation writes refresh the active paper only. Reconcile the library
      // and graph once when leaving the reader, outside the selection hot path.
      if (view === "reader" && next !== "reader")
        void refresh().catch((cause: unknown) =>
          notify(errorText(cause), true),
        );
    },
    [view, paperId, refresh, notify],
  );
  const openSource = useCallback(
    (source: SourceRef) => {
      if (source.url && !source.paperId) {
        try {
          const url = new URL(source.url);
          if (["http:", "https:"].includes(url.protocol)) {
            window.open(url.href, "_blank", "noopener,noreferrer");
            return;
          }
        } catch {
          /* Display unavailable sources without navigating. */
        }
      }
      if (!source.paperId) {
        notify(
          source.title || source.citation || "这条来源尚未关联文献库论文。",
        );
        return;
      }
      const sourcePaper = snapshot.papers.find(
        (paper) => paper.id === source.paperId,
      );
      if (!sourcePaper) {
        notify("文献不在文献库中，请到回收站检查并恢复。", true);
        return;
      }
      setImportedId("");
      setPaperId(source.paperId);
      setJump({ page: source.page, quote: source.quote, nonce: Date.now() });
      setView("reader");
      setMenuOpen(false);
      window.history.replaceState(
        null,
        "",
        "/workspace?paperId=" +
          encodeURIComponent(source.paperId) +
          (source.page ? "&page=" + source.page : ""),
      );
      if (
        sourcePaper &&
        (sourcePaper.readStatus === "unread" ||
          (source.page !== undefined &&
            sourcePaper.lastReadPage !== source.page))
      ) {
        void patchJson("/papers/" + sourcePaper.id, {
          version: sourcePaper.version,
          readStatus:
            sourcePaper.readStatus === "unread"
              ? "reading"
              : sourcePaper.readStatus,
          ...(source.page ? { lastReadPage: source.page } : {}),
        })
          .then(refresh)
          .catch(() => undefined);
      }
    },
    [notify, refresh, snapshot.papers],
  );
  const openNote = useCallback(
    (note: ResearchNote) => {
      if (
        !snapshot.notes.some((entry) => entry.id === note.id) ||
        !snapshot.papers.some((paper) => paper.id === note.paperId)
      ) {
        notify("这份笔记或关联文献已不可用，请刷新或检查回收站。", true);
        return;
      }
      setNoteTarget({ id: note.id, nonce: ++navigationNonce.current });
      setView("notes");
      setMenuOpen(false);
      window.history.replaceState(
        null,
        "",
        "/workspace?view=notes&noteId=" + encodeURIComponent(note.id),
      );
    },
    [notify, snapshot.notes, snapshot.papers],
  );
  const openReview = useCallback(
    (deckId: string, reviewPaperId: string) => {
      if (!snapshot.papers.some((paper) => paper.id === reviewPaperId)) {
        notify("关联文献已不可用，请在回收站恢复后继续复习。", true);
        return;
      }
      setReviewTarget({
        deckId,
        paperId: reviewPaperId,
        nonce: ++navigationNonce.current,
      });
      setView("review");
      setMenuOpen(false);
      const params = new URLSearchParams({
        view: "review",
        deckId,
        reviewPaperId,
      });
      window.history.replaceState(null, "", "/workspace?" + params.toString());
    },
    [notify, snapshot.papers],
  );
  const reviewNote = useCallback(
    async (note: ResearchNote) => {
      const paper = snapshot.papers.find((entry) => entry.id === note.paperId);
      if (!paper) {
        notify("关联文献已不可用，请在回收站恢复后继续复习。", true);
        return;
      }
      try {
        if (parseReviewMarkdown(note.body).length) {
          const deck = await reviewFromNote(note);
          openReview(deck.id, deck.paperId);
        } else {
          openSource({ paperId: paper.id, page: paper.lastReadPage });
          setJump({
            nonce: ++navigationNonce.current,
            learning: {
              task: "quiz",
              source: { kind: "note", noteId: note.id, version: note.version },
            },
          });
        }
      } catch (error) {
        notify(errorText(error), true);
      }
    },
    [notify, openReview, openSource, snapshot.papers],
  );
  const topics = [
    ...new Set(snapshot.papers.map((paper) => paper.topic).filter(Boolean)),
  ];
  const runningCount = snapshot.history.filter(isRunActive).length;
  const title =
    view === "help"
      ? "使用说明"
      : view === "reader"
        ? "阅读工作台"
        : (NAV.find((entry) => entry.id === view)?.label ?? "任务与设置");

  const overlays = (
    <>
      {uploadOpen && (
        <UploadModal
          onReady={setImportedId}
          onClose={() => setUploadOpen(false)}
          onRefresh={refresh}
          notify={notify}
        />
      )}
      {toast && (
        <Toast
          message={toast.message}
          error={toast.error}
          onClose={closeToast}
        />
      )}
    </>
  );
  if (view === "home") {
    return (
      <div
        className={styles.workspaceRoot + " " + styles.coverRoot}
        data-research-workspace
      >
        {loadError && (
          <div className={styles.homeConnectionError} role="alert">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() =>
                void refresh().catch((error: unknown) =>
                  setLoadError(errorText(error)),
                )
              }
            >
              重新连接
            </button>
          </div>
        )}
        <ResearchHome
          importedId={importedId}
          papers={snapshot.papers}
          notes={snapshot.notes}
          graph={snapshot.graph}
          onNavigate={navigate}
          onSettings={() => navigate("settings")}
          onOpen={(paper) =>
            openSource({ paperId: paper.id, page: paper.lastReadPage })
          }
          onUpload={() => setUploadOpen(true)}
          onOpenNote={openNote}
          onOpenGraph={() => navigate("graph")}
        />
        {overlays}
      </div>
    );
  }

  return (
    <div
      className={styles.workspaceRoot}
      data-research-workspace
      data-reading={view === "reader" && activePaper ? "true" : undefined}
    >
      <PrintPaperHeading paper={view === "reader" ? activePaper : undefined} />
      <aside
        id="workspace-navigation"
        ref={sideNav}
        aria-label="工作区导航"
        className={menuOpen ? styles.sidebarOpen : styles.sidebar}
      >
        <button
          className={styles.brand}
          onClick={() => navigate("home")}
          title="返回首页"
        >
          <span className={styles.brandMark}>
            <Image
              src="/vendor/research-cover/brand.webp"
              width={44}
              height={44}
              sizes="44px"
              alt=""
            />
          </span>
          <span>
            <strong>教研阅记</strong>
          </span>
        </button>

        <nav className={styles.navigation} aria-label="主要导航">
          {NAV.map((entry) => (
            <button
              key={entry.id}
              className={
                view === entry.id ||
                (view === "reader" && entry.id === "library")
                  ? styles.navActive
                  : styles.navItem
              }
              aria-current={
                view === entry.id ||
                (view === "reader" && entry.id === "library")
                  ? "page"
                  : undefined
              }
              onClick={() => navigate(entry.id)}
            >
              <entry.icon size={18} />
              <span>{entry.label}</span>
              {entry.id === "library" && (
                <small>{snapshot.papers.length}</small>
              )}
              {entry.id === "notes" && snapshot.notes.length > 0 && (
                <small>{snapshot.notes.length}</small>
              )}
            </button>
          ))}
        </nav>
        <div className={styles.topicHeading}>
          <span>我的研究主题</span>
          <button
            className={styles.iconButton}
            onClick={() => {
              setMenuOpen(false);
              setUploadOpen(true);
            }}
            title="导入新主题的论文"
          >
            <Plus size={14} />
          </button>
        </div>
        <div className={styles.topicList}>
          {topics.slice(0, 7).map((label, index) => (
            <button
              key={label}
              onClick={() => {
                setTopic(label);
                navigate("library");
              }}
              className={
                view === "library" && topic === label ? styles.topicActive : ""
              }
            >
              <i
                className={index % 2 ? styles.topicTeal : styles.topicIndigo}
              />
              <span>{label}</span>
              <small>
                {
                  snapshot.papers.filter((paper) => paper.topic === label)
                    .length
                }
              </small>
            </button>
          ))}
        </div>
        <div className={styles.sidebarSpacer} />
        <button
          className={view === "help" ? styles.navActive : styles.navItem}
          onClick={() => navigate("help")}
        >
          <CircleHelp size={17} />
          <span>使用说明</span>
        </button>

        <button
          className={
            view === "tasks" || view === "settings"
              ? styles.navActive
              : styles.navItem
          }
          onClick={() => navigate("tasks")}
        >
          <Settings size={17} />
          <span>任务与设置</span>
          {runningCount > 0 && <small>{runningCount}</small>}
        </button>
      </aside>
      {menuOpen && (
        <button
          className={styles.menuScrim}
          aria-label="收起导航"
          onClick={closeNavigation}
        />
      )}
      <div className={styles.mainColumn} inert={menuOpen}>
        <header className={styles.topbar}>
          <div className={styles.topbarTitle}>
            <button
              ref={mobileToggle}
              aria-controls="workspace-navigation"
              className={styles.mobileMenu}
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="打开导航"
              aria-expanded={menuOpen}
            >
              <Menu size={21} />
            </button>
            {view === "reader" && activePaper ? (
              <ReaderTitle
                key={activePaper.id}
                paper={activePaper}
                onBack={() => navigate("library")}
              />
            ) : (
              <strong>{title}</strong>
            )}
          </div>
          <form
            className={styles.globalSearch}
            onSubmit={(event) => {
              event.preventDefault();
              navigate("search");
            }}
          >
            {view === "reader" && activePaper ? (
              <button
                type="button"
                className={styles.searchTrigger}
                aria-label="打开研究资料搜索"
                onClick={() => searchInput.current?.focus()}
              >
                <Search size={15} />
              </button>
            ) : (
              <Search size={16} />
            )}
            <input
              ref={searchInput}
              aria-label="搜索研究资料"
              placeholder="搜索论文、笔记、概念…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              maxLength={400}
            />
            <kbd>Ctrl K</kbd>
          </form>
          <div className={styles.topbarEnd}>
            {view === "reader" && activePaper && (
              <a
                className={styles.readerPdfLink}
                href={"/api/research/papers/" + activePaper.id + "/pdf"}
                download={activePaper.filename}
                aria-label="打开 PDF"
                title="打开 PDF"
              >
                <ArrowUpRight size={15} />
                <span>PDF</span>
              </a>
            )}
            <button
              className={styles.iconButton}
              onClick={() => navigate("help")}
              aria-label="打开使用说明"
              title="使用说明"
            >
              <CircleHelp size={18} />
            </button>
            <AccountMenu />
            <button
              className={styles.profileButton}
              onClick={() => navigate("settings")}
              title="工作区设置"
              aria-label="打开任务与设置"
            >
              <Settings size={16} />
            </button>
          </div>
        </header>
        <main
          ref={mainRegion}
          tabIndex={-1}
          aria-label={title}
          className={
            view === "reader" ? styles.mainReading : styles.mainContent
          }
          onClickCapture={(event) => {
            if (!(event.target instanceof Element)) return;
            const anchor = event.target.closest("a");
            if (
              !anchor ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            const url = new URL(anchor.href, window.location.origin);
            if (
              url.origin !== window.location.origin ||
              url.pathname !== "/workspace"
            )
              return;
            const targetPaper =
              url.searchParams.get("paperId") ?? url.searchParams.get("paper");
            if (!targetPaper) return;
            event.preventDefault();
            const page = Number(url.searchParams.get("page"));
            openSource({
              paperId: targetPaper,
              page: Number.isInteger(page) && page > 0 ? page : undefined,
            });
          }}
        >
          {view === "reader" && activePaper && (
            <>
              <button
                type="button"
                className={styles.skipToQuestion}
                onClick={focusQuestion}
              >
                跳到提问
              </button>
              <button
                type="button"
                className={styles.skipToQuestion}
                onClick={() => navigate("settings")}
              >
                转到工作区设置
              </button>
              {snapshot.history.some(
                (r) =>
                  r.paperId === activePaper.id &&
                  r.mode !== "graph" &&
                  !r.question.startsWith("[文献对照]"),
              ) && (
                <button
                  type="button"
                  className={styles.skipToQuestion}
                  onClick={() => {
                    revealMobileAssistant();
                    mainRegion.current
                      ?.querySelector<HTMLButtonElement>(
                        "[data-reader-assistant]",
                      )
                      ?.click();
                    requestAnimationFrame(() => {
                      mainRegion.current
                        ?.querySelector<HTMLElement>("[data-discussion-actions]")
                        ?.focus();
                    });
                  }}
                >
                  跳到对话管理
                </button>
              )}
            </>
          )}
          {!data && !loadError && <Loading />}
          {loadError && (
            <div className={styles.loadError}>
              <EmptyState
                icon={<CircleAlert size={25} />}
                title="工作区暂时无法载入"
                description={loadError}
                action={
                  <button
                    className={styles.primaryButton}
                    onClick={() =>
                      void refresh().catch((error: unknown) =>
                        setLoadError(errorText(error)),
                      )
                    }
                  >
                    <RefreshCw size={15} />
                    重新连接
                  </button>
                }
              />
            </div>
          )}
          {data && (
            <>
              <div hidden={view !== "synthesis"}>
                <ResearchSynthesis
                  papers={snapshot.papers}
                  onOpen={openSource}
                  onRefresh={refresh}
                  notify={notify}
                />
              </div>
              {view === "library" && (
                <LibraryView
                  data={snapshot}
                  topic={topic}
                  setTopic={setTopic}
                  onUpload={() => setUploadOpen(true)}
                  onOpen={(paper) =>
                    openSource({
                      paperId: paper.id,
                    })
                  }
                  onRefresh={refresh}
                  onNotes={() => navigate("notes")}
                  onGraph={() => navigate("graph")}
                  notify={notify}
                />
              )}
              {view === "reader" &&
                (activePaper ? (
                  <ResearchReader
                    key={activePaper.id}
                    paper={activePaper}
                    papers={snapshot.papers}
                    knowledge={snapshot.knowledge}
                    history={snapshot.history}
                    jump={jump}
                    onSettings={() => navigate("settings")}
                    onRefresh={refresh}
                    onOpenSource={openSource}
                    onOpenReview={openReview}
                    notify={notify}
                  />
                ) : (
                  <EmptyState
                    title={
                      paperId ? "文献已移出文献库" : "选择一篇论文开始阅读"
                    }
                    description={paperId ? "可在文献库的回收站中恢复。" : ""}
                    action={
                      <button
                        className={styles.primaryButton}
                        onClick={() => navigate("library")}
                      >
                        前往文献库
                        <ArrowRight size={15} />
                      </button>
                    }
                  />
                ))}
              {view === "notes" && (
                <ResearchNotes
                  key={
                    noteTarget
                      ? noteTarget.id + ":" + noteTarget.nonce
                      : "notes-default"
                  }
                  initialNoteId={noteTarget?.id}
                  notes={snapshot.notes}
                  papers={snapshot.papers}
                  onRefresh={refresh}
                  onOpenSource={openSource}
                  onReview={reviewNote}
                  notify={notify}
                />
              )}
              {view === "review" && (
                <ReviewWorkspace
                  key={reviewTarget.nonce}
                  papers={snapshot.papers}
                  notes={snapshot.notes}
                  initialDeckId={reviewTarget.deckId}
                  initialPaperId={reviewTarget.paperId}
                  onOpenSource={openSource}
                  onCreateQuiz={(paperId) => {
                    openSource({ paperId });
                    setJump({
                      nonce: ++navigationNonce.current,
                      learning: { task: "quiz", source: { kind: "paper" } },
                    });
                  }}
                  onRefresh={refresh}
                  notify={notify}
                />
              )}
              {view === "education" && (
                <ResearchKnowledge
                  entries={snapshot.knowledge}
                  onRefresh={refresh}
                  onOpenSource={openSource}
                  notify={notify}
                />
              )}
              {view === "search" && (
                <SearchView
                  query={search}
                  onQuery={setSearch}
                  onOpenSource={openSource}
                />
              )}
              {view === "memory" && (
                <ResearchMemory
                  papers={snapshot.papers}
                  onOpenSource={openSource}
                  notify={notify}
                />
              )}
              {view === "graph" && (
                <ResearchGraph
                  graph={snapshot.graph}
                  papers={snapshot.papers}
                  onRefresh={refresh}
                  onOpenSource={openSource}
                  notify={notify}
                />
              )}
              {view === "help" && (
                <ResearchHelp
                  papers={snapshot.papers}
                  onNavigate={navigate}
                  onOpenPaper={(id) => openSource({ paperId: id })}
                />
              )}
              {(view === "tasks" || view === "settings") && (
                <TasksSettings
                  key={view}
                  initialTab={view}
                  returnPaper={activePaper}
                  returnPage={
                    returnPosition?.paperId === paperId
                      ? returnPosition.page
                      : undefined
                  }
                  history={snapshot.history}
                  papers={snapshot.papers}
                  onRefresh={refresh}
                  onOpenSource={openSource}
                  notify={notify}
                />
              )}
            </>
          )}
        </main>
      </div>
      {overlays}
    </div>
  );
}

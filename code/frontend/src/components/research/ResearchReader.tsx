"use client";
import { AccountMenu, useAccountUser } from "./account/AccountGate";
import { PdfReader, type PdfReaderEditState } from "@/components/pdf/PdfReader";
import type {
  ResearchAnnotation,
  KnowledgeEntry,
  ResearchMode,
  ResearchNote,
  ResearchPaper,
  ResearchRun,
  ResearchSelection,
  SourceRef,
} from "@/lib/research/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  errorText,
  isRunActive,
  postJson,
  researchApi,
  uncertainWrite,
  type PaperDetail,
} from "./api";
import {
  mergeAnnotation,
  newestDetail,
  submitAnnotation,
  type SavedAnnotation,
} from "./annotations/annotation-sync";
import selectionStyles from "./annotations/selection.module.css";
import { responseSources, type ResearchProposal } from "./reader-context";
import { ReaderProjectMemory } from "./memory/ReaderProjectMemory";
import { showCitation } from "./reader-layout/citation";
import { ReaderQuote, ReaderSidebarTabs } from "./memory/ReaderSidebarTabs";
import {
  latestDiscussion,
  readerDiscussions,
} from "./memory/reader-memory-state";
import { ReaderAnnotations } from "./study/ReaderAnnotations";
import { ReadingControls } from "./study/ReadingControls";
import {
  ResizableReader,
  revealMobileAssistant,
} from "./reader-layout/ResizableReader";
import { useReaderTextSize } from "./study/ReaderTextSize";
import type { LearningRequest } from "@/lib/research/learning-types";
import { learningTitle } from "@/lib/research/learning-types";
import { NoteEditor, type NoteDraft } from "./learning/NoteEditor";
import { ReaderNotes } from "./learning/ReaderNotes";
import { LearningComposer } from "./learning/LearningComposer";
import {
  parseReviewMarkdown,
  reviewFromRun,
  reviewFromNote,
} from "./learning/review-actions";
import { ReaderCommentDialog } from "./reader-layout/ReaderCommentDialog";
import { ReaderSelectionBar } from "./annotations/ReaderSelectionBar";
import { useQuickHighlight } from "./annotations/useQuickHighlight";
import { watchRun } from "./qa/watch-run";
import { currentReport, isPaperReport, reportRequest } from "./qa/paper-report";
import { ReaderAnswer } from "./qa/ReaderAnswer";
import { ReaderQuestionComposer } from "./qa/ReaderQuestionComposer";
import { useQuestionDraft } from "./qa/useQuestionDraft";
import { DiscussionControls } from "./qa/discussion/DiscussionControls";
import {
  ReaderConversation,
  RecentDiscussions,
  RunActions,
  WaitingStatus,
} from "./qa/discussion/ReaderConversation";
import { questionSignature } from "./qa/question-draft";
import { questionPolicy } from "@/lib/research/question-policy";
import {
  canEditQuestion,
  findAcceptedSubmission,
  questionIssue,
  readerError,
  repeatSubmission,
  type ReaderSubmission,
} from "./qa/reader-actions";
import discussion from "./qa/discussion/discussion.module.css";
import { useHighlightColor } from "./annotations/useHighlightColor";
import { HighlightUndoNotice } from "./annotations/HighlightUndoNotice";
import { captureReaderSelection } from "./reader-layout/capture-selection";
import { useSelectionGesture } from "./reader-layout/useSelectionGesture";
import { coalesceRequest } from "./reader-layout/coalesce-request";
import { findPassageDiscussion } from "./qa/discussion/passage-thread";
import styles from "./styles";
export interface ReaderJump {
  page?: number;
  quote?: string;
  nonce: number;
  learning?: LearningRequest;
}
export function ResearchReader({
  paper,
  papers,
  knowledge,
  history: allHistory,
  jump,
  onRefresh,
  onOpenSource,
  onSettings,
  notify,
  onOpenReview,
}: {
  paper: ResearchPaper;
  papers: ResearchPaper[];
  knowledge: KnowledgeEntry[];
  history: ResearchRun[];
  jump: ReaderJump | null;
  onRefresh(): Promise<void>;
  onOpenSource(source: SourceRef): void;
  onSettings(): void;
  notify(message: string, error?: boolean): void;
  onOpenReview(deckId: string, paperId: string): void;
}) {
  const [removedIds, setRemovedIds] = useState<Set<string>>(() => new Set());
  const history = useMemo(
    () =>
      readerDiscussions(allHistory).filter(
        (item) => item.paperId === paper.id && !removedIds.has(item.id),
      ),
    [allHistory, paper.id, removedIds],
  );
  const [detail, setDetail] = useState<PaperDetail | null>(null);
  const [tab, setTab] = useState<"ai" | "notes" | "annotations">("ai");
  const textSize = useReaderTextSize();
  const highlightColor = useHighlightColor();
  const [continuousHighlight, setContinuousHighlight] = useState(false);
  useEffect(() => {
    if (!continuousHighlight) return;
    const stop = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented)
        setContinuousHighlight(false);
    };
    document.addEventListener("keydown", stop);
    return () => document.removeEventListener("keydown", stop);
  }, [continuousHighlight]);
  const [currentPage, setCurrentPage] = useState(
    jump?.page ?? paper.lastReadPage ?? 1,
  );
  const [selectionToolsVisible, setSelectionToolsVisible] = useState(true);
  const questionDraft = useQuestionDraft(paper, papers);
  const {
    selection,
    setSelection,
    question,
    setQuestion,
    sourcePaperIds,
    setSourcePaperIds,
    answerStyle = "discussion",
    setAnswerStyle,
    referenceConceptIds,
    setReferenceConceptIds,
  } = questionDraft;
  const [projectId, setProjectId] = useState("");
  const activeSourceIds = sourcePaperIds.filter((id) =>
    papers.some((entry) => entry.id === id),
  );
  const [run, setRun] = useState<ResearchRun | null>(() =>
    latestDiscussion(history, paper.id),
  );
  const report = !!run && isPaperReport(run.mode);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [removing, setRemoving] = useState(false);
  const readerAccount = useAccountUser();
  const needsPersonalModel =
    readerAccount && !readerAccount.legacy && !readerAccount.configured;
  const [failure, setFailure] = useState<{
    setup?: boolean;
    submission: ReaderSubmission;
    message: string;
    unknown?: Set<string>;
  } | null>(null);
  const stopRequested = useRef(false);
  const answerAnchor = useRef<HTMLDivElement>(null);
  const currentRevision =
    detail?.paper.contentRevision ?? paper.contentRevision;
  const [connectionWarning, setConnectionWarning] = useState("");
  const [commentText, setCommentText] = useState("");
  const [commentPage, setCommentPage] = useState(1);
  const [commentSelection, setCommentSelection] =
    useState<ResearchSelection | null>(null);
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentSaving, setCommentSaving] = useState(false);
  const [pendingComment, setPendingComment] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null);
  const [learningComposer, setLearningComposer] =
    useState<LearningRequest | null>(jump?.learning ?? null);
  const [pendingLearning, setPendingLearning] = useState<{
    runId: string;
    task: LearningRequest["task"];
  } | null>(null);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [draftProposal, setDraftProposal] = useState<ResearchProposal | null>(
    null,
  );
  const [permissionPending, setPermissionPending] = useState("");
  const readerRoot = useRef<HTMLDivElement>(null);
  const questionInput = useRef<HTMLTextAreaElement>(null);
  const assistantScroll = useRef<HTMLDivElement>(null);
  const startLocked = useRef(false);
  const reviewLocked = useRef(false);
  const handledLearning = useRef(new Set<string>());
  const commentActionId = useRef("");
  const commentLocked = useRef(false);
  const nativeEdit = useRef<PdfReaderEditState>({
    dirty: false,
    saving: false,
  });
  const generating = starting || isRunActive(run);
  const active = generating || removing || stopping;
  const src = "/api/research/papers/" + paper.id + "/pdf";
  useEffect(() => {
    const area = assistantScroll.current;
    const marker = answerAnchor.current;
    if (!area) return;
    const top =
      marker && run?.id && !report
        ? area.scrollTop +
          marker.getBoundingClientRect().top -
          area.getBoundingClientRect().top -
          6
        : 0;
    area.scrollTo({ top });
  }, [run?.id, report]);

  const readDetail = useMemo(
    () =>
      coalesceRequest(() => researchApi<PaperDetail>("/papers/" + paper.id)),
    [paper.id],
  );
  const detailPaperId = useRef(paper.id);
  const loadDetail = useCallback(async () => {
    const result = await readDetail();
    if (detailPaperId.current === result.paper.id)
      setDetail((prior) => newestDetail(prior, result));
  }, [readDetail]);
  async function showSavedAnnotation(result?: SavedAnnotation) {
    const merged = result && mergeAnnotation(detail, result);
    if (!merged || !result) {
      await loadDetail();
      return;
    }
    setDetail(
      (prior) => mergeAnnotation(prior, result) ?? newestDetail(prior, merged),
    );
  }
  function canWriteAnnotation() {
    if (nativeEdit.current.dirty || nativeEdit.current.saving) {
      notify("请等待当前批注保存完成。", true);
      return false;
    }
    return true;
  }
  const quickHighlight = useQuickHighlight({
    paper,
    detail,
    color: highlightColor.color,
    beforeWrite: canWriteAnnotation,
    onSaved: async (result, submitted) => {
      // Never clear a newer drag while the previous mark is in flight.
      if (!submitted || questionDraft.capture().selection === submitted) {
        const browserSelection = window.getSelection();
        if (
          browserSelection?.anchorNode &&
          readerRoot.current?.contains(browserSelection.anchorNode) &&
          (!submitted || browserSelection.toString().trim() === submitted.text)
        )
          browserSelection.removeAllRanges();
        setSelectionToolsVisible(false);
      }
      await showSavedAnnotation(result);
    },
    notify,
  });
  const protectAnnotation =
    quickHighlight.saving ||
    !!quickHighlight.unconfirmed ||
    commentSaving ||
    (commentOpen && !!commentText.trim());
  useEffect(() => {
    if (!protectAnnotation) return;
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [protectAnnotation]);
  useEffect(() => {
    detailPaperId.current = paper.id;
    let disposed = false;
    void readDetail()
      .then((result) => {
        if (!disposed && result.paper.id === paper.id)
          setDetail((prior) => newestDetail(prior, result));
      })
      .catch((error: unknown) => {
        if (!disposed) notify(errorText(error), true);
      });
    return () => {
      disposed = true;
    };
  }, [paper.id, readDetail, notify]);

  const onPdfEdit = useCallback(
    (state: PdfReaderEditState) => {
      nativeEdit.current = state;
      if (state.dirty || state.saving) setSelection(null);
    },
    [setSelection],
  );
  const activeRunId = run && isRunActive(run) ? run.id : null;
  const activeMode = activeRunId ? run?.mode : undefined;
  useEffect(() => {
    if (!activeRunId) return;
    return watchRun(
      activeRunId,
      (next) => {
        if (
          next.paperId !== paper.id ||
          next.mode !== activeMode ||
          next.id !== activeRunId
        ) {
          setRun((current) => (current?.id === activeRunId ? null : current));
          notify("返回的任务与当前论文不匹配，请重新打开原文。", true);
          return;
        }
        setRun((current) =>
          current?.id === activeRunId && isRunActive(current) ? next : current,
        );
        if (!isRunActive(next))
          void onRefresh().catch(() =>
            notify("分析已结束，工作区暂未刷新。", true),
          );
      },
      setConnectionWarning,
      () => {
        setRun((current) => (current?.id === activeRunId ? null : current));
        setRemovedIds((prior) => new Set([...prior, activeRunId]));
        notify("这条回答已不可访问，请检查登录状态和历史。", true);
        void onRefresh().catch(() => {});
      },
    );
  }, [activeRunId, activeMode, paper.id, notify, onRefresh]);

  useEffect(() => {
    if (!jump?.page || !readerRoot.current) return;
    const pageNumber = jump.page;
    let clearCitation: (() => void) | undefined;
    let tries = 0;
    const timer = setInterval(() => {
      const readyReader = readerRoot.current?.querySelector<HTMLElement>(
        '[data-pdf-ready="true"]',
      );
      const target = readyReader?.querySelector<HTMLElement>(
        '.page[data-page-number="' + pageNumber + '"]',
      );
      if (target) {
        target.scrollIntoView({ block: "start", behavior: "smooth" });
        if (jump.quote) clearCitation = showCitation(target, jump.quote);
        target.classList.add(...styles.citationTarget.split(/\s+/));
        setTimeout(
          () => target.classList.remove(...styles.citationTarget.split(/\s+/)),
          2400,
        );
        clearInterval(timer);
      } else if (++tries > 35) clearInterval(timer);
    }, 200);
    return () => {
      clearInterval(timer);
      clearCitation?.();
    };
  }, [jump]);
  function captureSelection(mouseDrag = false) {
    if (!readerRoot.current) return;
    let submitted = false;
    captureReaderSelection(
      readerRoot.current,
      detail,
      paper,
      (next) => {
        setSelection(next);
        setSelectionToolsVisible(!!next);
        if (
          !submitted &&
          mouseDrag &&
          continuousHighlight &&
          next?.rects?.length &&
          !quickHighlight.saving &&
          !quickHighlight.undoing &&
          !quickHighlight.unconfirmed &&
          !commentSaving
        ) {
          submitted = true;
          void quickHighlight.save(next);
        }
      },
      (message) => notify(message, true),
    );
  }
  useSelectionGesture(readerRoot, captureSelection);

  async function start(
    mode: ResearchMode,
    prompt?: string,
    learning?: LearningRequest,
    explicitSelection?: ResearchSelection,
  ): Promise<boolean> {
    if (isPaperReport(mode)) {
      // Ignore question drafts, selections, projects and discussion sources.
      return send({
        revision: currentRevision,
        request: reportRequest(paper.id, mode),
      });
    }
    const fromInput = mode === "ask" && prompt === undefined && !learning;
    const settings = questionDraft.capture();
    const value = learning
      ? learningTitle(learning)
      : (prompt ?? settings.question).trim();
    if (fromInput && questionIssue(settings.question)) return false;
    const useSelection = !learning || learning.source.kind === "selection";
    return send({
      revision: currentRevision,
      draft: fromInput ? settings : undefined,
      request: {
        paperId: paper.id,
        projectId: projectId || undefined,
        question: value || "请分析这篇论文的研究问题、方法、结果与局限。",
        mode,
        learning,
        answerStyle: settings.answerStyle ?? answerStyle,
        referenceConceptIds:
          settings.answerStyle === "grounded"
            ? []
            : settings.referenceConceptIds,
        selection: useSelection
          ? (explicitSelection ?? settings.selection ?? undefined)
          : undefined,
        sourcePaperIds:
          mode === "ask" && !learning && !value.startsWith("[学习笔记:")
            ? settings.sourcePaperIds.filter((id) =>
                papers.some((entry) => entry.id === id),
              )
            : undefined,
      },
    });
  }

  async function accept(entry: ResearchRun, submission: ReaderSubmission) {
    const { request, draft } = submission;
    if (
      entry.paperId !== paper.id ||
      entry.mode !== request.mode ||
      (isPaperReport(entry.mode) &&
        entry.contentRevision !== submission.revision)
    )
      throw new Error("返回的任务与当前文献不符，请重新打开原文。");
    setFailure(null);
    setRun(entry);
    setConnectionWarning("");
    if (request.learning)
      setPendingLearning({ runId: entry.id, task: request.learning.task });
    if (draft) {
      const unchanged =
        questionSignature(questionDraft.capture()) === questionSignature(draft);
      questionDraft.clearAccepted(draft);
      if (
        unchanged &&
        entry.answerStyle === "discussion" &&
        draft.referenceConceptIds === undefined
      )
        setReferenceConceptIds(entry.referenceConceptIds ?? []);
    }
    if (stopRequested.current && isRunActive(entry)) await stopRun(entry);
    else if (!isRunActive(entry))
      void onRefresh().catch(() =>
        notify("任务已结束，工作区暂未刷新。", true),
      );
  }

  async function send(submission: ReaderSubmission): Promise<boolean> {
    if (active || startLocked.current) return false;
    const { request } = submission;
    if (
      request.paperId !== paper.id ||
      submission.revision !== currentRevision ||
      request.sourcePaperIds?.some(
        (id) => !papers.some((item) => item.id === id && !item.trashedAt),
      )
    ) {
      notify("原文或来源已有变化，请核对后重新提问。", true);
      return false;
    }
    const policy = questionPolicy(
      request.learning?.reflection || request.question,
      request.selection,
    );
    if (policy.blocked || questionIssue(request.question)) {
      notify(
        policy.blocked ? policy.message : questionIssue(request.question),
        true,
      );
      return false;
    }
    startLocked.current = true;
    stopRequested.current = false;
    setStarting(true);
    revealMobileAssistant();
    setTab("ai");
    const known = new Set(history.map((item) => item.id));
    if (run) known.add(run.id);
    try {
      // Never repeat a write whose acknowledgement was lost. First read the
      // latest history and let the reader decide whether to send again.
      if (failure?.unknown) {
        await checkSubmission(failure.submission, failure.unknown);
        return false;
      }
      setFailure(null);
      // Do not leave an old answer under a new or failed report request.
      if (isPaperReport(request.mode)) setRun(null);
      if (!navigator.onLine) {
        if (request.learning) notify("网络已断开，恢复连接后可重试。", true);
        setFailure({
          submission,
          message: "网络已断开，尚未发送。恢复连接后可重试。",
        });
        return false;
      }
      if (needsPersonalModel) {
        const message = "尚未设置个人模型。请先配置，再发送问题。";
        if (request.learning) notify(message, true);
        setFailure({ submission, message, setup: true });
        return false;
      }
      const result = await researchApi<{ run: ResearchRun }>("/runs", {
        method: "POST",
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(60000),
      });
      if (!result?.run?.id) throw new TypeError("未收到发送结果");
      await accept(result.run, submission);
      return true;
    } catch (error) {
      if (uncertainWrite(error))
        return await checkSubmission(submission, known);
      const message = readerError(error);
      setFailure({ submission, message });
      if (request.learning) notify(message, true);
      return false;
    } finally {
      startLocked.current = false;
      stopRequested.current = false;
      setStarting(false);
      setStopping(false);
    }
  }

  async function checkSubmission(
    submission: ReaderSubmission,
    existingIds: Set<string>,
  ) {
    try {
      const { history: latest } = await researchApi<{ history: ResearchRun[] }>(
        "/runs?paperId=" + encodeURIComponent(paper.id),
        { signal: AbortSignal.timeout(12000) },
      );
      const accepted = findAcceptedSubmission(submission, existingIds, latest);
      if (accepted) {
        await accept(accepted, submission);
        notify("已找回这次提问，无需重复发送。");
        return true;
      }
      setFailure({
        submission,
        message: "连接中断，最新历史中暂未找到本次请求。可稍后手动重试。",
      });
    } catch {
      setFailure({
        submission,
        unknown: existingIds,
        message:
          "连接中断，尚未确认发送结果。请恢复网络后先核对历史，避免重复提交。",
      });
    }
    return false;
  }

  async function stopRun(entry: ResearchRun) {
    try {
      const result = await researchApi<{ run: ResearchRun }>(
        "/runs/" + entry.id,
        {
          method: "POST",
          body: JSON.stringify({ action: "cancel" }),
          signal: AbortSignal.timeout(15000),
        },
      );
      if (
        result.run.id !== entry.id ||
        result.run.paperId !== paper.id ||
        result.run.mode !== entry.mode
      )
        throw new Error("停止操作返回了不同任务");
      setRun((current) => (current?.id === entry.id ? result.run : current));
      void onRefresh().catch(() =>
        notify("工作区暂未刷新，请稍后重试。", true),
      );
    } catch {
      notify("暂未确认停止，请检查连接和任务进度后再试。", true);
    } finally {
      setStopping(false);
    }
  }

  function cancel() {
    if (stopping) return;
    if (startLocked.current) {
      stopRequested.current = true;
      setStopping(true);
    } else if (run && isRunActive(run)) {
      setStopping(true);
      void stopRun(run);
    }
  }

  function repeat() {
    if (!run || active) return;
    if (
      run.learning &&
      (run.learning.source.kind === "note" ||
        run.learning.source.kind === "annotations")
    ) {
      setLearningComposer(run.learning);
      return;
    }
    const submission = repeatSubmission(run, detail?.paper ?? paper, papers);
    if (typeof submission === "string") notify(submission, true);
    else void send(submission);
  }

  function editQuestion() {
    if (!run || active || !canEditQuestion(run)) return;
    const submission = repeatSubmission(run, detail?.paper ?? paper, papers);
    if (typeof submission === "string") {
      notify(submission, true);
      return;
    }
    if (
      question.trim() &&
      question !== run.question &&
      !window.confirm("要用这条问题替换尚未发送的草稿吗？")
    )
      return;
    const { request } = submission;
    questionDraft.replaceInput({
      question: request.question,
      sourcePaperIds: request.sourcePaperIds ?? [paper.id],
      selection: request.selection ?? null,
      answerStyle: request.answerStyle,
      referenceConceptIds: request.referenceConceptIds,
    });
    setProjectId(request.projectId ?? "");
    if (!failure?.unknown) setFailure(null);
    requestAnimationFrame(() => {
      const field = questionInput.current;
      field?.focus();
      field?.setSelectionRange(
        request.question.length,
        request.question.length,
      );
    });
    notify("可修改后重新发送，原记录会保留。");
  }

  async function removeHistory(entry?: ResearchRun) {
    if (active || startLocked.current) return;
    const prompt = entry
      ? "确认删除这条问题和回答吗？"
      : "确认清空本篇论文的全部阅读助手对话吗？";
    if (
      !window.confirm(prompt + "删除后无法恢复。已保存的笔记和复习集会保留。")
    )
      return;
    startLocked.current = true;
    setRemoving(true);
    try {
      const { deletedIds } = await researchApi<{ deletedIds: string[] }>(
        "/runs",
        {
          method: "DELETE",
          body: JSON.stringify({ paperId: paper.id, runId: entry?.id }),
        },
      );
      const removed = new Set(deletedIds);
      setRemovedIds((prior) => new Set([...prior, ...deletedIds]));
      if (!entry || (run && removed.has(run.id))) {
        setRun(
          entry
            ? latestDiscussion(
                history.filter((item) => !removed.has(item.id)),
                paper.id,
              )
            : null,
        );
        setPendingLearning(null);
        setFailure(null);
        setConnectionWarning("");
      }
      if (!entry) {
        const draft = questionDraft.capture();
        questionDraft.replaceInput({
          ...draft,
          selection: null,
          sourcePaperIds: [paper.id],
          referenceConceptIds:
            draft.answerStyle === "grounded" ? [] : undefined,
        });
      }
      notify(entry ? "已删除本条对话。" : "已清空本篇对话。");
      await onRefresh().catch(() =>
        notify("记录已删除，工作区暂未刷新。", true),
      );
      questionInput.current?.focus();
    } catch (error) {
      notify(
        uncertainWrite(error)
          ? "尚未确认删除结果，请刷新工作区核对。"
          : readerError(error),
        true,
      );
    } finally {
      startLocked.current = false;
      setRemoving(false);
    }
  }
  async function permission(
    toolUseId: string,
    decision: "allow_once" | "deny_once",
  ) {
    if (!run) return;
    setPermissionPending(toolUseId);
    try {
      await postJson("/runs/" + run.id + "/permission", {
        toolUseId,
        decision,
      });
    } catch (error) {
      notify(errorText(error), true);
    } finally {
      setPermissionPending("");
    }
  }
  function prepareNote(
    body: string,
    title: string,
    suppliedSources?: SourceRef[],
    originatingRun: ResearchRun | null = run,
    origin?: string,
  ) {
    setDraftProposal(null);
    setNoteDraft({
      title,
      body,
      origin,
      runId: originatingRun?.id,
      kind:
        originatingRun?.mode === "card"
          ? "card"
          : originatingRun?.mode === "analyze"
            ? "analysis"
            : "reading",
      sources:
        suppliedSources ??
        (selection && body.startsWith("> ")
          ? [
              {
                paperId: paper.id,
                page: selection.page,
                quote: selection.quote,
                contentRevision: selection.contentRevision,
                title: paper.title,
              },
            ]
          : responseSources(body, {
              ...paper,
              contentRevision: run?.contentRevision ?? paper.contentRevision,
            })),
    });
  }
  function prepareComment(
    text: string,
    page?: number,
    source?: ResearchSelection | null,
  ) {
    if (!canWriteAnnotation()) return;
    setDraftProposal(null);
    const anchor = source === undefined ? (page ? null : selection) : source;
    setCommentSelection(anchor);
    setPendingComment(null);
    commentActionId.current = crypto.randomUUID();
    setCommentText(text);
    const visiblePage = Number(
      readerRoot.current
        ?.querySelector("[data-pdf-page]")
        ?.getAttribute("data-pdf-page"),
    );
    setCommentPage(
      page ??
        anchor?.page ??
        (visiblePage > 0 ? visiblePage : (jump?.page ?? 1)),
    );
    setCommentOpen(true);
  }
  function prepareProposal(proposal: ResearchProposal) {
    if (
      !run?.contentRevision ||
      run.contentRevision !==
        (detail?.paper.contentRevision ?? paper.contentRevision)
    ) {
      notify("论文正文已变化或来源版本缺失，请重新分析后保存。", true);
      return;
    }
    if (proposal.kind === "note") {
      prepareNote(proposal.body, proposal.title);
      setNoteDraft({
        title: proposal.title,
        body: proposal.body,
        runId: run.id,
        sources: [
          {
            paperId: paper.id,
            page: proposal.page,
            quote: proposal.quote,
            contentRevision: run.contentRevision,
            title: paper.title,
          },
        ],
      });
    } else {
      prepareComment(proposal.body);
      setCommentPage(proposal.page ?? 1);
      commentActionId.current = proposal.id;
    }
    setDraftProposal(proposal);
  }
  async function verifyProposalVersion() {
    if (!draftProposal) return true;
    const latest = await researchApi<PaperDetail>("/papers/" + paper.id);
    setDetail((prior) => newestDetail(prior, latest));
    if (
      !run?.contentRevision ||
      draftProposal.run_id !== run.id ||
      run.contentRevision !== latest.paper.contentRevision
    ) {
      notify("论文正文已变化或来源版本缺失，请重新分析后保存。", true);
      return false;
    }
    return true;
  }
  async function saveComment() {
    if (!commentText.trim() || commentLocked.current) return;
    if (nativeEdit.current.dirty || nativeEdit.current.saving) {
      notify("请先等待 PDF 阅读器中的批注保存完成，再写入这条评论。", true);
      return;
    }
    commentLocked.current = true;
    setCommentSaving(true);
    let attempt: Record<string, unknown> | null = null;
    try {
      if (!(await verifyProposalVersion())) return;
      if (commentText.length > 10000) {
        notify("PDF 评论最多 10000 字，请精简后保存。", true);
        return;
      }
      attempt = pendingComment ?? {
        paperId: paper.id,
        page: commentPage,
        text: draftProposal
          ? draftProposal.quote
          : (commentSelection?.text ?? ""),
        quote: draftProposal
          ? draftProposal.quote
          : (commentSelection?.quote ?? ""),
        comment: commentText.trim(),
        kind: "comment",
        color: highlightColor.color,
        rects:
          !draftProposal && commentSelection?.page === commentPage
            ? commentSelection.rects
            : undefined,
        contentRevision: draftProposal
          ? run?.contentRevision
          : commentSelection?.contentRevision,
        pdfEtag: detail?.paper.pdfEtag ?? paper.pdfEtag,
        actionId: commentActionId.current,
      };
      const result = await submitAnnotation(attempt);
      setPendingComment(null);
      setCommentOpen(false);
      setSelectionToolsVisible(false);
      try {
        await showSavedAnnotation(result);
      } catch {
        notify("评论已保存，列表暂未刷新，请重新打开论文核对。", true);
        return;
      }
      notify(
        result.annotation.pdfSaved
          ? "评论已保存。"
          : "评论已记录，请检查 PDF 保存状态。",
        !result.annotation.pdfSaved,
      );
    } catch (error) {
      if (attempt && uncertainWrite(error)) {
        setPendingComment(attempt);
      } else {
        if (attempt) setPendingComment(null);
        notify(errorText(error), true);
      }
    } finally {
      commentLocked.current = false;
      setCommentSaving(false);
    }
  }
  const openRunReview = useCallback(
    async (entry: ResearchRun) => {
      if (reviewLocked.current) return;
      if (nativeEdit.current.dirty || nativeEdit.current.saving) {
        notify("请先保存 PDF 中的批注，再开始复习。", true);
        return;
      }
      reviewLocked.current = true;
      setReviewSaving(true);
      try {
        const deck = await reviewFromRun(entry, paper);
        onOpenReview(deck.id, paper.id);
      } catch (error) {
        notify(errorText(error), true);
      } finally {
        reviewLocked.current = false;
        setReviewSaving(false);
      }
    },
    [paper, onOpenReview, notify],
  );

  useEffect(() => {
    if (!jump?.learning) return;
    const request = jump.learning;
    queueMicrotask(() => setLearningComposer(request));
  }, [jump?.nonce, jump?.learning]);

  useEffect(() => {
    if (
      !pendingLearning ||
      !run ||
      run.id !== pendingLearning.runId ||
      isRunActive(run) ||
      handledLearning.current.has(run.id)
    )
      return;
    if (run.status !== "completed" || !run.answer) return;
    const entry = run;
    let disposed = false;
    queueMicrotask(() => {
      if (disposed) return;
      if (handledLearning.current.has(entry.id)) return;
      handledLearning.current.add(entry.id);
      if (pendingLearning.task === "notes")
        notify("笔记已生成，点击“编辑为笔记”核对并保存。");
      else if (pendingLearning.task === "quiz")
        notify("题目已就绪，点击“开始逐题复习”。");
    });
    return () => {
      disposed = true;
    };
  }, [pendingLearning, run, notify]);

  async function openNoteReview(note: ResearchNote) {
    if (nativeEdit.current.dirty || nativeEdit.current.saving) {
      notify("请先保存 PDF 中的批注，再开始复习。", true);
      return;
    }
    if (!parseReviewMarkdown(note.body).length) {
      setLearningComposer({
        task: "quiz",
        source: { kind: "note", noteId: note.id, version: note.version },
      });
      return;
    }
    if (reviewLocked.current) return;
    reviewLocked.current = true;
    setReviewSaving(true);
    try {
      const deck = await reviewFromNote(note);
      onOpenReview(deck.id, paper.id);
    } catch (error) {
      notify(errorText(error), true);
    } finally {
      reviewLocked.current = false;
      setReviewSaving(false);
    }
  }

  function reuseSources(entry: ResearchRun) {
    const currentRevision =
      detail?.paper.contentRevision ?? paper.contentRevision;
    if (
      !entry.contentRevision ||
      entry.contentRevision !== currentRevision ||
      (entry.selection?.contentRevision &&
        entry.selection.contentRevision !== currentRevision)
    ) {
      notify("原文版本已变化，请重新选择提问范围。", true);
      return;
    }
    const ids = entry.sourcePaperIds ?? [paper.id];
    if (ids.some((id) => !papers.some((item) => item.id === id))) {
      notify("部分资料已不在文献库，请先恢复。", true);
      return;
    }
    setSourcePaperIds(ids);
    setSelection(entry.selection ?? null);
    setAnswerStyle(entry.answerStyle ?? "grounded");
    const conceptsCurrent = (entry.referenceConcepts ?? []).every((ref) =>
      knowledge.some(
        (item) => item.id === ref.id && item.version === ref.version,
      ),
    );
    setReferenceConceptIds(
      conceptsCurrent ? entry.referenceConceptIds : undefined,
    );
    if (!conceptsCurrent) notify("参考概念已更新，将重新匹配当前条目。");
    questionInput.current?.focus();
  }
  function focusQuestion() {
    revealMobileAssistant();
    setTab("ai");
    if (!active) {
      const draft = questionDraft.capture();
      const previous = findPassageDiscussion(
        history,
        detail?.paper ?? paper,
        draft.selection,
        draft.answerStyle ?? "discussion",
        draft.referenceConceptIds,
      );
      if (draft.selection) setRun(previous);
      if (previous && draft.referenceConceptIds === undefined)
        setReferenceConceptIds(previous.referenceConceptIds ?? []);
    }
    setTimeout(() => questionInput.current?.focus(), 0);
  }
  function askAnnotation(annotation: ResearchAnnotation) {
    const quote =
      annotation.quote.trim() ||
      (annotation.kind === "highlight" ? annotation.text.trim() : "");
    setSelection(
      quote
        ? {
            page: annotation.page,
            text: quote,
            quote,
            rects: annotation.rects,
            contentRevision:
              annotation.contentRevision ??
              detail?.paper.contentRevision ??
              paper.contentRevision,
            pdfEtag: detail?.paper.pdfEtag ?? paper.pdfEtag,
          }
        : null,
    );
    setSelectionToolsVisible(false);
    if (!quote && !question.trim())
      setQuestion(
        `请结合第 ${annotation.page} 页，讨论我的批注：${annotation.comment || annotation.text}`,
      );
    focusQuestion();
  }
  return (
    <div className={styles.readerPage}>
      <ResizableReader
        className={styles.readingWorkspace}
        sourceJump={jump?.page ? jump.nonce : undefined}
      >
        <section className={styles.pdfPane}>
          <div
            ref={readerRoot}
            className={
              quickHighlight.pending?.selection === selection
                ? styles.pdfMount + " " + selectionStyles.pendingMark
                : styles.pdfMount
            }
            data-mark-color={quickHighlight.pending?.request.color}
            onKeyUpCapture={(event) => {
              if (
                !(event.target instanceof Node) ||
                !event.currentTarget.contains(event.target)
              )
                return;
              if (
                (event.shiftKey &&
                  /^(Arrow|Home$|End$|Page)/.test(event.key)) ||
                ((event.ctrlKey || event.metaKey) &&
                  event.key.toLowerCase() === "a")
              )
                captureSelection();
            }}
          >
            <PdfReader
              compactToolbar
              continuousHighlight={continuousHighlight}
              onContinuousHighlight={(value) => {
                setContinuousHighlight(value);
                if (value) {
                  setSelectionToolsVisible(false);
                  notify("已开启连续高亮，鼠标拖选后自动保存。按 Esc 退出。");
                }
              }}
              onQuickComment={(page) => prepareComment("", page)}
              documentVersion={detail?.paper.pdfEtag}
              contentRevision={
                detail?.paper.contentRevision ?? paper.contentRevision
              }
              onEditStateChange={onPdfEdit}
              onDocumentSaved={() => {
                void loadDetail().catch((error: unknown) =>
                  notify(errorText(error), true),
                );
              }}
              src={src}
              title={paper.title}
              editable
              chatPrompts={false}
              positionKey={"research:" + paper.id}
              onPageChange={setCurrentPage}
              onAskSelection={({ page, quote }) => {
                setSelection({
                  page,
                  text: quote,
                  quote,
                  contentRevision:
                    detail?.paper.contentRevision ?? paper.contentRevision,
                  pdfEtag: detail?.paper.pdfEtag ?? paper.pdfEtag,
                });
                setSelectionToolsVisible(false);
                focusQuestion();
              }}
            />
          </div>
          {selection && selectionToolsVisible && (
            <ReaderSelectionBar
              selection={selection}
              saving={quickHighlight.saving || commentSaving}
              aiBusy={active}
              color={highlightColor.color}
              onColor={highlightColor.setColor}
              onAsk={focusQuestion}
              onHighlight={() => void quickHighlight.save(selection)}
              onComment={() => prepareComment("")}
              onExplain={() =>
                void start("ask", undefined, {
                  task: "explain",
                  source: { kind: "selection" },
                  detail: "brief",
                })
              }
              onExcerpt={() =>
                prepareNote(
                  "> " + selection.text + "\n\n## 我的思考\n\n",
                  paper.title.slice(0, 20) + " · 阅读摘录",
                  undefined,
                  null,
                )
              }
              onClear={() => setSelection(null)}
            />
          )}
          <HighlightUndoNotice
            notice={quickHighlight.notice}
            pendingPage={quickHighlight.pending?.request.page}
            unconfirmedPage={quickHighlight.unconfirmed?.request.page}
            onRetry={() => void quickHighlight.retry()}
            busy={quickHighlight.undoing || quickHighlight.saving}
            onUndo={() => void quickHighlight.undo()}
            onDismiss={quickHighlight.dismiss}
          />
          <ReaderQuote key={jump?.nonce} quote={jump?.quote} />
        </section>
        <aside
          className={styles.readerSidebar}
          data-ai-text-size={textSize.size}
        >
          <ReaderSidebarTabs
            tab={tab}
            onTab={setTab}
            notes={detail?.notes.length ?? 0}
            size={textSize.size}
            onSize={textSize.change}
          />
          {tab === "ai" && (
            <>
              <div className={styles.aiScroll} ref={assistantScroll}>
                <ReadingControls
                  onQuiz={() => setLearningComposer({ task: "quiz", source: { kind: "paper" } })}
                  needsModel={!!needsPersonalModel}
                  onReadNotes={() => setTab("notes")}
                  paper={detail?.paper ?? paper}
                  hasCard={
                    run?.mode === "card" ||
                    history.some((item) => item.mode === "card")
                  }
                  hasAnalysis={
                    run?.mode === "analyze" ||
                    history.some((item) => item.mode === "analyze")
                  }
                  papers={papers}
                  selectedIds={activeSourceIds}
                  onSelection={setSourcePaperIds}
                  active={active}
                  empty={!run}
                  run={run}
                  textLength={
                    detail?.pages.reduce(
                      (sum, page) => sum + page.text.length,
                      0,
                    ) ?? 0
                  }
                  answerStyle={answerStyle}
                  selection={selection}
                  onRun={(mode, prompt) => void start(mode, prompt)}
                />
                <ReaderProjectMemory
                  paperId={paper.id}
                  projectId={projectId}
                  onProject={setProjectId}
                  run={report ? null : run}
                  disabled={active}
                />
                <div
                  ref={answerAnchor}
                  tabIndex={-1}
                  role="group"
                  aria-label="本次回答"
                />
                {(run || latestDiscussion(history, paper.id)) && (
                  <RunActions
                    run={run}
                    active={active}
                    onEdit={editQuestion}
                    onRepeat={repeat}
                    onDelete={() => {
                      if (run) void removeHistory(run);
                    }}
                    onClear={() => void removeHistory()}
                  />
                )}
                {run && (
                  <>
                    <ReaderConversation
                      run={run}
                      history={history}
                      active={active}
                      onOpen={setRun}
                    />
                    <ReaderAnswer
                      key={run.id}
                      run={run}
                      paper={detail?.paper ?? paper}
                      papers={papers}
                      currentRevision={
                        detail?.paper.contentRevision ?? paper.contentRevision
                      }
                      active={active}
                      permissionPending={permissionPending}
                      connectionWarning={activeRunId ? connectionWarning : ""}
                      reviewSaving={reviewSaving}
                      onPrepare={prepareProposal}
                      onPermission={permission}
                      onReview={openRunReview}
                      onNote={prepareNote}
                      onComment={(text) =>
                        prepareComment(
                          text,
                          run.selection?.page,
                          run.selection ?? null,
                        )
                      }
                      onExplain={(request, source) =>
                        start("ask", undefined, request, source)
                      }
                      onOpenSource={onOpenSource}
                      onSettings={onSettings}
                      onUseSources={() => reuseSources(run)}
                    />
                  </>
                )}
                <RecentDiscussions
                  runs={history}
                  paperId={paper.id}
                  revision={currentRevision}
                  currentRunId={run?.id}
                  active={active}
                  onOpen={(entry) => {
                    if (!active) setRun(entry);
                  }}
                />
              </div>
              <ReaderQuestionComposer
                selection={selection}
                question={question}
                inputRef={questionInput}
                active={generating || stopping}
                stopping={stopping}
                collapseOn={failure ? undefined : run?.id}
                progress={
                  generating || stopping ? (
                    <WaitingStatus starting={starting} stopping={stopping} />
                  ) : removing ? (
                    <small className={discussion.waiting} role="status">
                      正在删除记录…
                    </small>
                  ) : failure ? (
                    <section
                      className={discussion.recovery}
                      aria-label="发送未完成"
                    >
                      <span role="alert">
                        {failure.setup && !needsPersonalModel
                          ? "个人模型已配置，请确认后发送。"
                          : failure.message + " 也可先写笔记。"}
                      </span>
                      {failure.setup && needsPersonalModel ? (
                        <AccountMenu variant="settings" />
                      ) : (
                        <button
                          type="button"
                          onClick={() => void send(failure.submission)}
                        >
                          {failure.unknown
                            ? "核对发送状态"
                            : failure.setup
                              ? "发送问题"
                              : "重试"}
                        </button>
                      )}
                      {!failure.unknown && (
                        <button type="button" onClick={() => setFailure(null)}>
                          关闭提示
                        </button>
                      )}
                    </section>
                  ) : null
                }
                sources={activeSourceIds.length}
                status={questionDraft.status}
                available={questionDraft.available}
                controls={
                  <DiscussionControls
                    answerStyle={answerStyle}
                    knowledge={knowledge}
                    query={[
                      selection?.text ?? selection?.quote ?? "",
                      question,
                    ].join("\n")}
                    referenceConceptIds={referenceConceptIds}
                    onStyle={setAnswerStyle}
                    onConcepts={setReferenceConceptIds}
                  />
                }
                onQuestion={(value) => {
                  if (failure?.submission.draft && !failure.unknown)
                    setFailure(null);
                  setQuestion(value);
                }}
                onFocus={() => {
                  const live = window.getSelection();
                  if (
                    !questionDraft.capture().selection &&
                    live?.anchorNode &&
                    readerRoot.current?.contains(live.anchorNode)
                  )
                    captureSelection();
                }}
                onClearSelection={() => setSelection(null)}
                onSend={() => void start("ask")}
                onStop={() => void cancel()}
              />
              {run?.status === "completed" &&
                run.answer &&
                (!report || currentReport(run, paper.id, currentRevision)) && (
                  <button
                    type="button"
                    className={styles.skipToQuestion}
                    onClick={() => {
                      const area = assistantScroll.current;
                      const target = area?.querySelector<HTMLButtonElement>(
                        "[data-answer-sources] button",
                      );
                      if (target) target.focus();
                      else answerAnchor.current?.focus();
                    }}
                  >
                    跳到回答或引用
                  </button>
                )}
            </>
          )}
          {tab === "notes" && (
            <ReaderNotes
              notes={detail?.notes ?? []}
              notify={notify}
              onDeleted={async (id) => {
                setDetail((previous) =>
                  previous && previous.paper.id === paper.id
                    ? {
                        ...previous,
                        notes: previous.notes.filter((note) => note.id !== id),
                      }
                    : previous,
                );
                await onRefresh();
              }}
              active={active || reviewSaving}
              onCreate={() =>
                prepareNote(
                  "",
                  paper.title.slice(0, 20) + " · 我的思考",
                  undefined,
                  null,
                )
              }
              onEdit={(note) => {
                setDraftProposal(null);
                setNoteDraft(note);
              }}
              onOrganize={() =>
                setLearningComposer({
                  task: "notes",
                  source: selection ? { kind: "selection" } : { kind: "paper" },
                })
              }
              onQuiz={() =>
                setLearningComposer({
                  task: "quiz",
                  source: selection ? { kind: "selection" } : { kind: "paper" },
                })
              }
              onReview={(note) => void openNoteReview(note)}
              onOpenSource={onOpenSource}
            />
          )}
          {tab === "annotations" && (
            <ReaderAnnotations
              detail={detail}
              paper={paper}
              onAdd={() => prepareComment("")}
              currentPage={currentPage}
              onAsk={askAnnotation}
              onOpenSource={onOpenSource}
              notify={notify}
              beforeWrite={() => {
                if (nativeEdit.current.dirty || nativeEdit.current.saving) {
                  notify("请先保存阅读器中尚未提交的批注。", true);
                  return false;
                }
                return true;
              }}
              onSaved={async () => {
                setSelection(null);
                await loadDetail();
              }}
            />
          )}
        </aside>
      </ResizableReader>
      {noteDraft && (
        <NoteEditor
          paper={paper}
          draft={noteDraft}
          onClose={() => setNoteDraft(null)}
          beforeSave={verifyProposalVersion}
          onSaved={async () => {
            await Promise.all([loadDetail(), onRefresh()]);
          }}
          onOpenSource={onOpenSource}
          notify={notify}
        />
      )}
      {learningComposer && (
        <LearningComposer
          paper={paper}
          detail={detail}
          selection={selection}
          initial={learningComposer}
          onClose={() => setLearningComposer(null)}
          onGenerate={(request) => start("ask", undefined, request)}
        />
      )}
      {commentOpen && (
        <ReaderCommentDialog
          pageCount={paper.pageCount}
          page={commentPage}
          text={commentText}
          quote={draftProposal ? draftProposal.quote : commentSelection?.quote}
          proposal={!!draftProposal}
          saving={commentSaving}
          unconfirmed={!!pendingComment}
          onPage={setCommentPage}
          onText={setCommentText}
          onClose={() => {
            setPendingComment(null);
            setCommentOpen(false);
          }}
          onSave={() => void saveComment()}
        />
      )}
    </div>
  );
}

import type {
  ResearchPaper,
  ResearchRun,
  StartResearchRunInput,
} from "@/lib/research/types";
import { initialQuizCount, learningTitle } from "@/lib/research/learning-types";
import { ResearchApiError } from "../api";
import { runContextMetadata } from "./run-context";
import { isPaperReport, reportRequest } from "./paper-report";
import type { QuestionInput } from "./question-draft";

export const QUESTION_LIMIT = 30000;

export function questionIssue(value: string) {
  if (!value.trim()) return "请输入问题，也可以选择上方的示例。";
  if (value.length > QUESTION_LIMIT)
    return (
      "问题最多 30000 个字符，请删减 " +
      (value.length - QUESTION_LIMIT) +
      " 个字符或分段发送。"
    );
  return "";
}

export type ReaderRequest = Omit<StartResearchRunInput, "context">;
export interface ReaderSubmission {
  request: ReaderRequest;
  revision: string;
  draft?: QuestionInput;
}

export function canEditQuestion(entry: ResearchRun) {
  return (
    entry.mode === "ask" &&
    !entry.learning &&
    !/^\s*\[(学习笔记:|学习讲解\]|理解反馈\]|文献对照\])/.test(entry.question)
  );
}

// Cross-references in notes can be listed as sources even though the user
// did not select those full papers. Never expand a retry to those documents.
function directSources(entry: ResearchRun) {
  let scope: { related?: unknown; relatedRevisions?: unknown };
  try {
    scope = JSON.parse(entry.contextScope || "{}") ?? {};
  } catch {
    return null;
  }
  if (scope.related === undefined)
    return entry.sourcePaperIds?.length === 1
      ? { ids: [entry.paperId], revisions: [] }
      : null;
  if (
    !Array.isArray(scope.related) ||
    !scope.related.every(
      (id) => typeof id === "string" && entry.sourcePaperIds?.includes(id),
    )
  )
    return null;
  return {
    ids: [...new Set([entry.paperId, ...scope.related])],
    revisions: Array.isArray(scope.relatedRevisions)
      ? scope.relatedRevisions
      : [],
  };
}

// Recreate only recorded inputs. A different selection in the reader must never
// change the meaning of an earlier question or expand its scope.
export function repeatSubmission(
  entry: ResearchRun,
  paper: ResearchPaper,
  papers: ResearchPaper[],
): ReaderSubmission | string {
  if (entry.paperId !== paper.id || entry.mode === "graph")
    return "请返回这条记录所属的论文。";
  if (isPaperReport(entry.mode))
    return {
      revision: paper.contentRevision,
      request: reportRequest(paper.id, entry.mode),
    };
  const context = runContextMetadata(entry, paper, papers);
  if (!context.canUseSources) return context.cannotUseReason;
  const { mode } = entry;
  const learning =
    entry.learning?.task === "quiz" && entry.learning.count !== undefined
      ? { ...entry.learning, count: initialQuizCount(entry.learning.count) }
      : entry.learning;
  const direct = canEditQuestion(entry) ? directSources(entry) : undefined;
  if (direct === null) return "无法确认当时选中的论文，请重新选择来源。";
  if (
    direct?.revisions.some(
      (ref) =>
        !ref ||
        !papers.some(
          (item) => item.id === ref.id && item.contentRevision === ref.revision,
        ),
    )
  )
    return "关联论文已有更新，请核对后重新选择来源。";
  return {
    revision: paper.contentRevision,
    request: {
      paperId: paper.id,
      mode,
      question: learning ? learningTitle(learning) : entry.question,
      learning,
      answerStyle: entry.answerStyle ?? "grounded",
      referenceConceptIds: entry.referenceConceptIds ?? [],
      selection: entry.selection,
      sourcePaperIds: direct?.ids,
      projectId: entry.memoryContext?.projectId,
    },
  };
}

function sameIds(a: string[], b: string[]) {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** A lost acknowledgement is not permission to start another paid task. */
export function findAcceptedSubmission(
  { request, revision }: ReaderSubmission,
  existingIds: Set<string>,
  latest: ResearchRun[],
) {
  return latest.find((entry) => {
    if (
      existingIds.has(entry.id) ||
      entry.paperId !== request.paperId ||
      entry.contentRevision !== revision ||
      entry.mode !== request.mode
    )
      return false;
    if (isPaperReport(request.mode)) {
      return (
        entry.question === request.question &&
        !entry.selection &&
        !entry.learning &&
        entry.answerStyle === "grounded" &&
        !entry.memoryContext &&
        entry.sourcePaperIds?.length === 1 &&
        entry.sourcePaperIds[0] === request.paperId
      );
    }
    if (
      request.projectId &&
      request.learning?.task !== "quiz" &&
      request.projectId !== entry.memoryContext?.projectId
    )
      return false;
    if (request.learning || entry.learning) {
      if (
        !request.learning ||
        !entry.learning ||
        request.learning.task !== entry.learning.task ||
        request.learning.count !== entry.learning.count ||
        request.learning.detail !== entry.learning.detail ||
        request.learning.reflection !== entry.learning.reflection ||
        JSON.stringify(request.learning.source) !==
          JSON.stringify(entry.learning.source)
      )
        return false;
    } else if (entry.question !== request.question) return false;
    if (
      request.sourcePaperIds &&
      !sameIds(request.sourcePaperIds, directSources(entry)?.ids ?? [])
    )
      return false;
    if (
      request.mode === "ask" &&
      !request.learning &&
      (request.answerStyle !== entry.answerStyle ||
        (request.referenceConceptIds &&
          !sameIds(
            request.referenceConceptIds,
            entry.referenceConceptIds ?? [],
          )))
    )
      return false;
    const selected =
      request.learning && request.learning.source.kind !== "selection"
        ? undefined
        : request.selection;
    return (
      selected?.page === entry.selection?.page &&
      (selected?.text ?? selected?.quote ?? "").trim() ===
        (entry.selection?.text ?? entry.selection?.quote ?? "").trim()
    );
  });
}

export function readerError(error: unknown) {
  if (error instanceof ResearchApiError) {
    if (error.status === 401) return "登录已过期，请重新登录后再试。";
    if (error.status === 429) return "请求较多，请稍等片刻再重试。";
    if (error.status === 403) return "当前账号无法执行此操作，请核对登录账号。";
  }
  const raw =
    typeof error === "string"
      ? error
      : error instanceof ResearchApiError
        ? error.message
        : "";
  if (/超时|timeout|timed out/i.test(raw))
    return "等待回答超时，请缩小选文范围后重试。";
  if (/API[ _-]?key|密钥|模型配置|凭据/i.test(raw))
    return "模型连接需要检查，请在任务与设置中核对个人模型。";
  if (
    /^[^<>]{1,180}$/.test(raw) &&
    /[\u4e00-\u9fff]/.test(raw) &&
    !/token|prompt|timeout|\bapi\b|\b[45]\d\d\b|https?:|exception|request[_ -]?id|stack/i.test(
      raw,
    )
  )
    return raw;
  return "暂时无法连接服务，请检查网络后重试。";
}

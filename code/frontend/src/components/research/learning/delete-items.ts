import type { ResearchNote } from "@/lib/research/types";
import type { ReviewDeck, ReviewQuestion } from "@/lib/research/review/types";
import { researchApi, WORKSPACE_CHANGE_KEY } from "../api";
import { reviewDraftKey } from "../review/review-session";
import { NOTE_DRAFT_PREFIX, readLocalNote } from "./note-drafts";

type NoteTarget = Pick<ResearchNote, "id" | "version" | "paperId">;
export type ReviewTarget =
  | { kind: "deck"; deck: ReviewDeck }
  | { kind: "question"; deck: ReviewDeck; question: ReviewQuestion };

function clearDeletedDrafts(remove: (storage: Storage) => void) {
  try {
    remove(window.localStorage);
    window.localStorage.setItem(WORKSPACE_CHANGE_KEY, crypto.randomUUID());
  } catch {
    // The server already committed the deletion. Storage may be disabled.
  }
}

export async function deleteSavedNote(note: NoteTarget) {
  const result = await researchApi<{ deleted: true }>(
    "/notes/" + encodeURIComponent(note.id),
    { method: "DELETE", body: JSON.stringify({ version: note.version }) },
  );
  if (result?.deleted !== true)
    throw new Error("未收到删除确认，请刷新笔记列表核对。");
  clearDeletedDrafts((storage) => {
    // A generated note has both per-tab drafts and a binding to its source.
    // Leaving the binding behind prevents saving a new note from that source.
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index);
      if (!key?.startsWith(NOTE_DRAFT_PREFIX)) continue;
      const entry = readLocalNote(storage, key);
      if (
        entry?.type === "binding"
          ? entry.noteId === note.id && entry.paperId === note.paperId
          : entry?.model.id === note.id && entry.model.paperId === note.paperId
      )
        storage.removeItem(key);
    }
  });
}

export async function deleteReviewItem(target: ReviewTarget) {
  const { deck } = target;
  const single = target.kind === "question";
  if (single && !deck.questions.some((q) => q.id === target.question.id))
    throw new Error("该题已不在当前复习集，请刷新后重试。");
  const result = await researchApi<{ deck: ReviewDeck | null }>(
    "/review/" + encodeURIComponent(deck.id) + (single ? "/question" : ""),
    {
      method: "DELETE",
      body: JSON.stringify({
        version: deck.version,
        ...(single ? { questionId: target.question.id } : {}),
      }),
    },
  );
  const next = result?.deck;
  if (
    single && deck.questions.length > 1
      ? !next ||
        next.id !== deck.id ||
        !Array.isArray(next.questions) ||
        next.questions.some((q) => q.id === target.question.id)
      : next !== null
  )
    throw new Error("未收到删除确认，请刷新复习集核对。");
  clearDeletedDrafts((storage) => {
    for (const q of single ? [target.question] : deck.questions)
      storage.removeItem(reviewDraftKey(deck.id, q.id));
  });
  return next;
}

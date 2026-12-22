import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WORKSPACE_CHANGE_KEY } from "@/components/research/api";
import {
  deleteReviewItem,
  deleteSavedNote,
} from "@/components/research/learning/delete-items";
import { localNoteKey } from "@/components/research/learning/note-drafts";
import { reviewDraftKey } from "@/components/research/review/review-session";
import type { ReviewDeck } from "@/lib/research/review/types";

const values = new Map<string, string>();
const request = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const note = { id: "note-a", paperId: "paper-a", version: 4 };
const deck: ReviewDeck = {
  id: "deck-a",
  paperId: "paper-a",
  version: 7,
  title: "Test",
  createdAt: "2026-10-31T00:00:00Z",
  updatedAt: "2026-10-31T00:00:00Z",
  session: { currentQuestionId: "q1", onlyMissed: false },
  contentRevision: "r1",
  questions: ["q1", "q2"].map((id) => ({
    id,
    question: id,
    answer: "answer",
    response: "",
    sources: [],
    attempts: [],
    attemptCount: 0,
    excluded: id === "q2",
  })),
};

beforeEach(() => {
  values.clear();
  request.mockReset();
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("window", {
    localStorage: {
      get length() {
        return values.size;
      },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  values.set(reviewDraftKey(deck.id, "q1"), "draft1");
  values.set(reviewDraftKey(deck.id, "q2"), "draft2");
  values.set(reviewDraftKey("deck-b", "q1"), "other");
});
afterEach(() => vi.unstubAllGlobals());

function checkRequest(path: string, expected: unknown) {
  expect(request).toHaveBeenCalledTimes(1);
  const [url, init] = request.mock.calls[0];
  expect(url).toBe("/api/research" + path);
  expect(init.method).toBe("DELETE");
  expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
  expect(JSON.parse(String(init.body))).toEqual(expected);
}

function putNoteDraft(id: string) {
  const model = {
    ...note,
    id,
    title: "Test",
    body: "Local edit",
    kind: "reading",
    sources: [],
    confirmed: false,
    origin: "manual",
    slot: "slot-a",
  };
  const key = localNoteKey(model);
  values.set(
    key,
    JSON.stringify({
      type: "draft",
      schema: 1,
      key,
      model,
      updatedAt: new Date().toISOString(),
      token: "tab-a",
    }),
  );
  return key;
}

it("clears only drafts and generation bindings belonging to the deleted note", async () => {
  const key = putNoteDraft(note.id);
  const other = putNoteDraft("note-b");
  const origin = localNoteKey({ paperId: note.paperId, origin: "run-a" });
  values.set(
    origin,
    JSON.stringify({
      type: "binding",
      schema: 1,
      key: origin,
      noteId: note.id,
      paperId: note.paperId,
    }),
  );
  request.mockResolvedValueOnce(Response.json({ deleted: true }));
  await deleteSavedNote(note);
  checkRequest("/notes/note-a", { version: 4 });
  expect(values.has(key)).toBe(false);
  expect(values.has(origin)).toBe(false);
  expect(values.has(other)).toBe(true);
  expect(values.has(WORKSPACE_CHANGE_KEY)).toBe(true);
  expect(values.get(reviewDraftKey(deck.id, "q1"))).toBe("draft1");
});

it("preserves drafts and does not retry a version conflict", async () => {
  const key = putNoteDraft(note.id);
  request.mockResolvedValueOnce(
    Response.json({ error: "已更新" }, { status: 409 }),
  );
  await expect(deleteSavedNote(note)).rejects.toThrow("已更新");
  checkRequest("/notes/note-a", { version: 4 });
  expect(values.has(key)).toBe(true);
  expect(values.has(WORKSPACE_CHANGE_KEY)).toBe(false);
});

it("deletes one paused question and preserves every other draft", async () => {
  const next = { ...deck, version: 8, questions: [deck.questions[0]] };
  request.mockResolvedValueOnce(Response.json({ deck: next }));
  const result = await deleteReviewItem({
    kind: "question",
    deck,
    question: deck.questions[1],
  });
  checkRequest("/review/deck-a/question", { version: 7, questionId: "q2" });
  expect(result).toEqual(next);
  expect(values.has(reviewDraftKey(deck.id, "q2"))).toBe(false);
  expect(values.get(reviewDraftKey(deck.id, "q1"))).toBe("draft1");
});

it("removes the empty deck after deleting the last question", async () => {
  request.mockResolvedValueOnce(Response.json({ deck: null }));
  const question = deck.questions[0];
  const result = await deleteReviewItem({
    kind: "question",
    deck: { ...deck, questions: [question] },
    question,
  });
  checkRequest("/review/deck-a/question", { version: 7, questionId: "q1" });
  expect(result).toBeNull();
  expect(values.has(reviewDraftKey(deck.id, "q1"))).toBe(false);
});

it("clears all answers in the specified deck only", async () => {
  request.mockResolvedValueOnce(Response.json({ deck: null }));
  await expect(deleteReviewItem({ kind: "deck", deck })).resolves.toBeNull();
  checkRequest("/review/deck-a", { version: 7 });
  expect(values.has(reviewDraftKey(deck.id, "q1"))).toBe(false);
  expect(values.has(reviewDraftKey(deck.id, "q2"))).toBe(false);
  expect(values.get(reviewDraftKey("deck-b", "q1"))).toBe("other");
});

it("retains answers if the server did not confirm deletion", async () => {
  request.mockResolvedValueOnce(Response.json({}));
  await expect(deleteReviewItem({ kind: "deck", deck })).rejects.toThrow(
    "未收到删除确认",
  );
  expect(values.get(reviewDraftKey(deck.id, "q1"))).toBe("draft1");
  expect(values.has(WORKSPACE_CHANGE_KEY)).toBe(false);
});

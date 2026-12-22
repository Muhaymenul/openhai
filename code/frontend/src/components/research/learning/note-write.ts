import type { ResearchNote } from "@/lib/research/types";
import {
  patchJson,
  researchApi,
  ResearchApiError,
  uncertainWrite,
} from "../api";
import {
  editableNote,
  sameNoteContent,
  type EditableNote,
} from "./note-drafts";

export function noteFields(value: EditableNote, confirmed: boolean) {
  return {
    paperId: value.paperId,
    title: value.title.trim(),
    body: value.body,
    kind: value.kind,
    sources: value.sources,
    runId: value.runId,
    confirmed,
    status: confirmed ? "confirmed" : "draft",
  };
}

// The store compares versions while holding its write lock. A preflight GET
// cannot prevent concurrent edits and adds a round trip to every save.
export async function writeExistingNote(
  snapshot: EditableNote,
  confirmed: boolean,
): Promise<{ note: ResearchNote; conflict: boolean }> {
  if (!snapshot.id || !snapshot.version)
    throw new Error("请先重新打开这条笔记，核对版本后再保存。");
  const path = "/notes/" + encodeURIComponent(snapshot.id);
  const fields = noteFields(snapshot, confirmed);
  try {
    const { note } = await patchJson<{ note: ResearchNote }>(path, {
      ...fields,
      version: snapshot.version,
    });
    if (
      note?.id !== snapshot.id ||
      note.paperId !== snapshot.paperId ||
      note.version !== snapshot.version + 1
    )
      throw new TypeError("笔记回执不完整，请重试核对。");
    return { note, conflict: false };
  } catch (reason) {
    if (
      !(reason instanceof ResearchApiError && reason.status === 409) &&
      !uncertainWrite(reason)
    )
      throw reason;
    // Read back once. Never repeat a write after a transport failure.
    const latest = await researchApi<{ note: ResearchNote }>(path).catch(
      () => null,
    );
    const note = latest?.note;
    if (
      !note ||
      note.id !== snapshot.id ||
      note.paperId !== snapshot.paperId ||
      note.version <= snapshot.version
    )
      throw reason;
    const committed =
      note.version === snapshot.version + 1 &&
      note.confirmed === confirmed &&
      note.runId === snapshot.runId &&
      sameNoteContent(editableNote(note), { ...snapshot, title: fields.title });
    return { note, conflict: !committed };
  }
}

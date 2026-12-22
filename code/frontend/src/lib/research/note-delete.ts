import {
  activeWorkspace,
  expectedVersion,
  mutateWorkspace,
  ResearchError,
  safeId,
} from "./store";
import type { SourceRef } from "./types";

/** Delete only the selected note in the current account's locked workspace. */
export async function deleteNote(id: string, version: number): Promise<void> {
  safeId(id);
  await mutateWorkspace((state) => {
    const note = activeWorkspace(state).notes.find((item) => item.id === id);
    if (!note) throw new ResearchError("未找到可删除的笔记", 404);
    expectedVersion(note.version, version);
    state.notes = state.notes.filter((entry) => entry.id !== id);
    delete state.noteHistory[id];
    for (const action of Object.values(state.actions)) {
      // A delayed save must not recreate the note after deletion.
      if (action.kind === "note" && action.id === id) {
        action.kind = "deleted";
        action.digest = "";
      }
    }

    const now = new Date().toISOString();
    const affected = (ref: SourceRef) => ref.noteId === id;
    const detached = (sources: SourceRef[]): SourceRef[] =>
      sources.flatMap((source) => {
        if (!affected(source)) return [source];
        // A note-only quotation must never turn into a paper quotation.
        if (!source.page && !source.annotationId) return [];
        const kept = { ...source };
        delete kept.noteId;
        delete kept.title;
        return [kept];
      });

    // Keep other authored content, review attempts and independent evidence.
    for (const item of [...state.notes, ...state.knowledge]) {
      if (!item.sources.some(affected)) continue;
      item.sources = detached(item.sources);
      item.version++;
      item.updatedAt = now;
    }
    for (const deck of state.reviewDecks ?? []) {
      let linked = deck.noteId === id;
      if (linked) {
        delete deck.noteId;
        delete deck.noteVersion;
      }
      for (const question of deck.questions) {
        if (!question.sources.some(affected)) continue;
        question.sources = detached(question.sources);
        linked = true;
      }
      if (!linked) continue;
      deck.sourceNoteDeleted = true;
      delete deck.checkedExcerpts;
      deck.version++;
      deck.updatedAt = now;
    }

    const graph = state.graph;
    const removed = new Set(
      graph.nodes.filter((item) => item.noteId === id).map((item) => item.id),
    );
    let graphChanged = removed.size > 0;
    graph.nodes = graph.nodes.filter((item) => !removed.has(item.id));
    graph.edges = graph.edges.filter(
      (edge) => !removed.has(edge.source) && !removed.has(edge.target),
    );
    for (const edge of graph.edges) {
      if (!edge.evidence.some(affected)) continue;
      edge.evidence = detached(edge.evidence);
      edge.version++;
      edge.updatedAt = now;
      graphChanged = true;
    }
    if (graphChanged) graph.version++;
    // Undo snapshots containing this note must not reintroduce its title or links.
    state.conceptMerges = state.conceptMerges?.filter(
      (merge) =>
        !merge.graphBefore.nodes.some((item) => item.noteId === id) &&
        !merge.graphBefore.edges.some((edge) => edge.evidence.some(affected)) &&
        !merge.knowledgeBefore.some((item) => item.sources.some(affected)),
    );
  });
}

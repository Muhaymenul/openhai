import { afterEach, describe, expect, it, vi } from "vitest";
import {
  highlightRequest,
  mergeAnnotation,
  newestDetail,
  submitAnnotation,
} from "@/components/research/annotations/annotation-sync";
import { uncertainWrite, type PaperDetail } from "@/components/research/api";
import { writeExistingNote } from "@/components/research/learning/note-write";
import { editableNote } from "@/components/research/learning/note-drafts";
import type {
  ResearchAnnotation,
  ResearchNote,
  ResearchPaper,
} from "@/lib/research/types";

const paper = {
  id: "paper-x",
  pdfEtag: "old",
  contentRevision: "text-unmodified",
  version: 3,
} as ResearchPaper;
const annotation = {
  id: "mark",
  paperId: paper.id,
  contentRevision: paper.contentRevision,
  version: 1,
  pdfSaved: true,
} as ResearchAnnotation;
const detail: PaperDetail = {
  paper,
  pages: [{ page: 1, text: "Example" }],
  annotations: [],
  notes: [],
};
const receipt = {
  paper: { ...paper, version: 4, pdfEtag: "new" },
  annotation,
  created: true,
};
const note: ResearchNote = {
  id: "note-a",
  version: 2,
  paperId: paper.id,
  title: "First note",
  body: "Revised",
  content: "Revised",
  kind: "reading",
  sources: [],
  confirmed: false,
  status: "draft",
  createdAt: "2026-01-01T10:10:10Z",
  updatedAt: "2026-01-01T10:10:10Z",
};
const draft = { ...editableNote(note), version: 1 };
const transport = () => {
  const mock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", mock);
  return mock;
};
afterEach(() => vi.unstubAllGlobals());

describe("saving annotations over a slow connection", () => {
  it("merges a confirmed append once, preserving pages and ignoring late GETs", () => {
    const updated = mergeAnnotation(detail, receipt)!;
    expect(updated.pages).toBe(detail.pages);
    expect(updated.notes).toBe(detail.notes);
    expect(updated.annotations).toEqual([annotation]);
    expect(mergeAnnotation(updated, { ...receipt, created: false })).toBe(
      updated,
    );
    expect(detail.annotations).toEqual([]);
    expect(newestDetail(updated, detail)).toBe(updated);
  });

  it("requests a fresh snapshot after version gaps, replacements or edits", () => {
    for (const changed of [
      { version: 8 },
      { contentRevision: "new-pdf" },
      { id: "different-paper" },
      { pdfEtag: paper.pdfEtag },
    ]) {
      expect(
        mergeAnnotation(detail, {
          ...receipt,
          paper: { ...receipt.paper, ...changed },
        }),
      ).toBeNull();
    }
    expect(mergeAnnotation(detail, { ...receipt, created: false })).toBeNull();
  });

  it("leaves retries to the reader and sends an identical request after a lost reply", async () => {
    const net = transport()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(Response.json({ ...receipt, created: false }));
    const request = highlightRequest(
      paper,
      {
        page: 1,
        text: "Example",
        rects: [[1, 2, 3, 4]],
      },
      "#f6c84c",
    );
    await expect(submitAnnotation(request)).rejects.toThrow("offline");
    expect(net).toHaveBeenCalledTimes(1);
    const recovered = await submitAnnotation(request);
    expect(recovered.created).toBe(false);
    expect(net.mock.calls[1][1]?.body).toBe(net.mock.calls[0][1]?.body);
    expect(request.pdfEtag).toBe("old");
    expect(request.actionId).toBeTruthy();
  });

  it("does not treat a truncated response as a saved comment", async () => {
    const net = transport().mockResolvedValueOnce(new Response("{"));
    const result = await submitAnnotation({ paperId: paper.id }).catch(
      uncertainWrite,
    );
    expect(result).toBe(true);
    expect(net).toHaveBeenCalledTimes(1);
  });
});

describe("conditional note edits", () => {
  it("uses one PATCH on success without a separate preflight GET", async () => {
    const net = transport().mockResolvedValueOnce(Response.json({ note }));
    await expect(writeExistingNote(draft, false)).resolves.toEqual({
      note,
      conflict: false,
    });
    expect(net).toHaveBeenCalledTimes(1);
    expect(net.mock.calls[0][1]?.method).toBe("PATCH");
    expect(JSON.parse(String(net.mock.calls[0][1]?.body))).toMatchObject({
      version: 1,
      body: "Revised",
    });
  });

  it("reads back a lost response without sending a second write", async () => {
    const net = transport()
      .mockRejectedValueOnce(new TypeError("connection interrupted"))
      .mockResolvedValueOnce(Response.json({ note }));
    await expect(writeExistingNote(draft, false)).resolves.toEqual({
      note,
      conflict: false,
    });
    expect(net.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual([
      "PATCH",
      "GET",
    ]);
  });

  it("keeps concurrent edits separate from a retry", async () => {
    const other = { ...note, body: "Another device" };
    const net = transport()
      .mockResolvedValueOnce(
        Response.json({ error: "changed" }, { status: 409 }),
      )
      .mockResolvedValueOnce(Response.json({ note: other }));
    expect(await writeExistingNote(draft, false)).toEqual({
      note: other,
      conflict: true,
    });
    expect(net).toHaveBeenCalledTimes(2);
    expect(draft.body).toBe("Revised");
  });

  it("propagates ambiguous failures and never retries an unauthorized write", async () => {
    const net = transport()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(
        Response.json({ error: "signed out" }, { status: 401 }),
      );
    await expect(writeExistingNote(draft, false)).rejects.toThrow("offline");
    await expect(writeExistingNote(draft, false)).rejects.toThrow("signed out");
    expect(net.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual([
      "PATCH",
      "GET",
      "PATCH",
    ]);
  });
});

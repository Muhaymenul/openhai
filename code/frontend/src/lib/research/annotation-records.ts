import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
} from "pdf-lib";
import { digest, mutateWorkspace, paperById, readWorkspace } from "./store";
import { readVersionedPdf, readVersionedPdfFile } from "../library/pdf/file";
import type { ResearchAnnotation } from "./types";
import { unpaintedRects } from "./highlight-selection";

type Mark = {
  name: string;
  refId: string;
  page: number;
  subtype: string;
  contents: string;
  rect: number[];
  dict: PDFDict;
  array: PDFArray;
  index: number;
};
export type ManagedMark = {
  name: string;
  page: number;
  contents: string;
  rects: number[][];
  kind: "comment" | "highlight";
  marks: Mark[];
  clipped?: boolean;
};
// The shared excerpt may be longer than its visible paint. Store it only
// once per clipped group, so a future deletion can reveal the covered text.
export const SOURCE_RECTS = PDFName.of("JYSourceRects");

function sourceRects(document: PDFDocument, mark: Mark) {
  const array = mark.dict.lookup(SOURCE_RECTS);
  if (!(array instanceof PDFArray) || !array.size() ||
      array.size() % 4 || array.size() > 4 * 300) return;
  const numbers = array.asArray();
  if (!numbers.every((part) => part instanceof PDFNumber)) return;
  const flat = numbers.map((part) => (part as PDFNumber).asNumber());
  const box = document.getPage(mark.page - 1).getCropBox();
  const rects: number[][] = [];
  for (let i = 0; i < flat.length; i += 4) {
    const rect = flat.slice(i, i + 4);
    if (!rect.every(Number.isFinite) || rect[0] >= rect[2] || rect[1] >= rect[3] ||
        rect[0] < box.x - 1 || rect[1] < box.y - 1 ||
        rect[2] > box.x + box.width + 1 || rect[3] > box.y + box.height + 1) return;
    rects.push(rect);
  }
  return rects;
}
const value = (dict: PDFDict, key: string) =>
  dict.lookupMaybe(PDFName.of(key), PDFString, PDFHexString)?.decodeText() ??
  "";

export function managedMarks(document: PDFDocument): ManagedMark[] {
  const marks: Mark[] = [];
  document.getPages().forEach((page, pageIndex) => {
    const array = page.node.Annots();
    if (!array) return;
    array.asArray().forEach((ref, index) => {
      const dict = document.context.lookup(ref);
      if (!(dict instanceof PDFDict) || !(ref instanceof PDFRef)) return;
      const name = value(dict, "NM");
      const subtype = dict
        .lookupMaybe(PDFName.of("Subtype"), PDFName)
        ?.asString();
      if (!["/Text", "/Highlight"].includes(subtype ?? "")) return;
      if (!name.startsWith("jy-") && !name.startsWith("papernook-")) return;
      const owner = value(dict, "PapernookAuthor");
      if (
        owner !== "local" &&
        !(name.startsWith("jy-") && subtype === "/Highlight" && !owner)
      )
        return;
      const rect =
        dict
          .lookupMaybe(PDFName.of("Rect"), PDFArray)
          ?.asArray()
          .map((v) => Number(v.toString())) ?? [];
      if (rect.length !== 4 || !rect.every(Number.isFinite)) return;
      marks.push({
        name,
        refId: `${ref.objectNumber}R${ref.generationNumber || ""}`,
        page: pageIndex + 1,
        subtype: subtype!,
        contents: value(dict, "Contents"),
        rect,
        dict,
        array,
        index,
      });
    });
  });
  // Earlier builds gave a highlight's Text companion an unrelated papernook NM.
  // Link only an unambiguous, identical-position/content companion; leave other notes alone.
  for (const text of marks.filter(
    (m) => m.subtype === "/Text" && m.name.startsWith("papernook-"),
  )) {
    const matches = marks.filter(
      (m) =>
        m.subtype === "/Highlight" &&
        m.name.startsWith("jy-") &&
        m.page === text.page &&
        m.contents === text.contents &&
        Math.abs(m.rect[0] - text.rect[0]) < 0.01 &&
        Math.abs(m.rect[1] - text.rect[1]) < 0.01,
    );
    const names = [...new Set(matches.map((m) => m.name))];
    if (names.length === 1) text.name = names[0];
  }
  const groups = new Map<string, ManagedMark>();
  for (const mark of marks) {
    let group = groups.get(mark.name);
    if (!group) {
      group = {
        name: mark.name,
        page: mark.page,
        contents: mark.contents,
        rects: [],
        kind: "comment",
        marks: [],
      };
      groups.set(mark.name, group);
    }
    group.marks.push(mark);
    if (mark.subtype === "/Text") group.contents = mark.contents;
    if (mark.subtype === "/Highlight") {
      group.kind = "highlight";
      group.rects.push(mark.rect);
    }
  }
  for (const group of groups.values()) {
    const first = group.marks.find((m) => m.subtype === "/Highlight");
    if (!first || !first.dict.has(SOURCE_RECTS)) continue;
    const source = sourceRects(document, first);
    if (source) {
      group.rects = source;
      group.clipped = true;
    }
  }
  return [...groups.values()];
}

export function highlightQuads([x, y, right, top]: number[]) {
  return [x, top, right, top, x, y, right, y];
}

/** Repaint only the spaces freed by removing an earlier highlight. Preserve
 * all existing PDF object references, pin contents and third-party marks. */
export function revealCoveredHighlights(document: PDFDocument, page: number) {
  const groups = managedMarks(document).filter(
    (group) => group.page === page && group.kind === "highlight",
  );
  const visible = groups.flatMap((group) => group.marks
    .filter((m) => m.subtype === "/Highlight" && m.page === page)
    .map((m) => m.rect));
  for (const group of groups) {
    if (!group.clipped) continue;
    const first = group.marks.find((m) => m.subtype === "/Highlight")!;
    for (const rect of unpaintedRects(group.rects, visible)) {
      const next = first.dict.clone();
      next.delete(SOURCE_RECTS);
      next.delete(PDFName.of("AP"));
      next.set(PDFName.of("Rect"), document.context.obj(rect));
      next.set(PDFName.of("QuadPoints"), document.context.obj(highlightQuads(rect)));
      first.array.push(document.context.register(next));
      visible.push(rect);
    }
  }
}

export async function synchronizeAnnotations(paperId: string): Promise<void> {
  const paper = await paperById(paperId);
  const current = await readVersionedPdf(
    paper.library.topic,
    paper.library.slug,
  );
  if (!current) return;
  const groups = managedMarks(
    await PDFDocument.load(current.bytes, { updateMetadata: false }),
  );
  await mutateWorkspace((state) => {
    const savedPaper = paperById(paperId, state);
    const old = state.annotations.filter((a) => a.paperId === paperId);
    const now = new Date().toISOString();
    const next = groups.map((group) => {
      const previous = old.find(
        (a) => (a.pdfName ?? `jy-${a.id}`) === group.name,
      );
      const id =
        previous?.id ??
        (group.name.startsWith("jy-")
          ? group.name.slice(3)
          : `pdf-${digest(`${paperId}:${group.name}`).slice(0, 32)}`);
      const comment =
        previous && !previous.comment && group.contents === previous.quote
          ? ""
          : group.contents;
      const annotation: ResearchAnnotation = previous
        ? {
            ...previous,
            pdfName: group.name,
            comment,
            page: group.page,
            kind: group.kind,
            rects: group.rects,
            pdfSaved: true,
          }
        : {
            id,
            paperId,
            page: group.page,
            text: "",
            quote: "",
            comment,
            color: "#f6c84c",
            rects: group.rects,
            kind: group.kind,
            pdfName: group.name,
            contentRevision: savedPaper.contentRevision,
            createdAt: now,
            updatedAt: now,
            version: 1,
            pdfSaved: true,
          };
      if (
        previous &&
        digest({ ...annotation, updatedAt: "", version: 0 }) !==
          digest({ ...previous, updatedAt: "", version: 0 })
      ) {
        annotation.version = previous.version + 1;
        annotation.updatedAt = now;
      }
      return annotation;
    });
    state.annotations = state.annotations
      .filter((a) => a.paperId !== paperId)
      .concat(next);
    if (savedPaper.pdfEtag !== current.etag)
      Object.assign(savedPaper, {
        pdfEtag: current.etag,
        version: savedPaper.version + 1,
        updatedAt: now,
      });
  });
}

export async function recoverChangedAnnotations(): Promise<void> {
  for (const paper of (await readWorkspace()).papers.filter(
    (value) => !value.trashedAt,
  )) {
    // Unchanged documents only need a stat/version check. Read and parse bytes
    // in synchronizeAnnotations only when an external writer changed the PDF.
    const current = await readVersionedPdfFile(
      paper.library.topic,
      paper.library.slug,
    );
    if (current && current.etag !== paper.pdfEtag)
      await synchronizeAnnotations(paper.id);
  }
}

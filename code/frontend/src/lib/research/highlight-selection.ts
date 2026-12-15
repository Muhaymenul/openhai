import type { ResearchAnnotation } from "./types";

const normalize = (value: string) =>
  value.normalize("NFKC").replace(/[\s\u00ad\u200b\ufeff]+/g, "").toLowerCase();

/**
 * Clip ink in PDF points, never in CSS pixels. Re-selecting a line at a
 * different zoom changes both baseline and glyph-box height. Subtract along
 * the text direction on a shared baseline to avoid hairlines above/below it.
 * For adjoining rows and corner intersections, remove only the intersection.
 */
function subtract(rect: number[], ink: number[], tolerance: number) {
  const [x, y, right, top] = rect;
  const left = Math.max(x, ink[0]), bottom = Math.max(y, ink[1]);
  const end = Math.min(right, ink[2]), high = Math.min(top, ink[3]);
  if (left >= end || bottom >= high) return [rect];
  const height = top - y, width = right - x;
  const sameRow = high - bottom >= 0.6 * Math.max(height, ink[3] - ink[1]);
  const sameColumn = end - left >= 0.6 * Math.max(width, ink[2] - ink[0]);
  const parts: number[][] = [];
  if (sameColumn && height > width && ink[3] - ink[1] > ink[2] - ink[0]) {
    if (bottom - y > tolerance) parts.push([x, y, right, bottom]);
    if (top - high > tolerance) parts.push([x, high, right, top]);
  } else {
    if (left - x > tolerance) parts.push([x, y, left, top]);
    if (right - end > tolerance) parts.push([end, y, right, top]);
    if (!sameRow) {
      if (bottom - y > tolerance) parts.push([left, y, end, bottom]);
      if (top - high > tolerance) parts.push([left, high, end, top]);
    }
  }
  return parts;
}

/** Return disjoint visible fragments, including within one browser selection. */
export function unpaintedRects(
  rects: number[][],
  painted: number[][] = [],
  tolerance = 1.5,
): number[][] {
  const result: number[][] = [];
  for (const rect of rects) {
    let pieces = [rect];
    for (const masks of [painted, result]) {
      for (const mask of masks) {
        if (!pieces.length) break;
        if (mask[0] >= rect[2] || rect[0] >= mask[2] ||
            mask[1] >= rect[3] || rect[1] >= mask[3]) continue;
        pieces = pieces.flatMap((piece) => subtract(piece, mask, tolerance));
      }
    }
    // Rejoin exact neighbors produced by splitting a later line around
    // multiple earlier fragments. Leave spaces and column gutters untouched.
    for (const piece of pieces) {
      let combined = piece;
      for (let i = result.length - 1; i >= 0; i--) {
        const old = result[i];
        if (old[1] === combined[1] && old[3] === combined[3] &&
            (old[2] === combined[0] || old[0] === combined[2])) {
          combined = [Math.min(old[0], combined[0]), old[1], Math.max(old[2], combined[2]), old[3]];
          result.splice(i, 1);
        }
      }
      result.push(combined);
    }
  }
  return result.length === rects.length && result.every((r, i) => r === rects[i])
    ? rects
    : result;
}

/** Match a passage by its page, text and PDF coordinates, independent of zoom/color. */
export function sameHighlightSelection(
  annotation: ResearchAnnotation,
  input: {
    paperId: string;
    page: number;
    quote: string;
    rects: number[][];
    contentRevision?: string;
  },
): boolean {
  if (
    annotation.kind !== "highlight" ||
    annotation.paperId !== input.paperId ||
    annotation.page !== input.page ||
    !input.quote.trim() ||
    normalize(annotation.quote || annotation.text) !== normalize(input.quote) ||
    (annotation.contentRevision &&
      input.contentRevision &&
      annotation.contentRevision !== input.contentRevision) ||
    !input.rects.length ||
    !annotation.rects.length
  )
    return false;
  return (
    !unpaintedRects(input.rects, annotation.rects).length &&
    !unpaintedRects(annotation.rects, input.rects).length
  );
}

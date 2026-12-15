/** One resolver per mounted viewer, including multiple readers on one page. */
interface SelectionViewport {
  width: number;
  height: number;
  convertToPdfPoint(x: number, y: number): number[];
}
export const selectionViewports = new WeakMap<
  Element,
  (pageIndex: number) => SelectionViewport | undefined
>();

type Box = Pick<DOMRectReadOnly, "top" | "left" | "bottom" | "right">;
type Rect = [number, number, number, number];

/**
 * A range across PDF.js spans contains the wrappers as well as the glyphs.
 * Measure the selected part of each text leaf once. This also drops BRs and
 * the page-sized endOfContent spacer used by the viewer while dragging.
 */
export function selectedTextBoxes(range: Range): Box[] {
  const root = range.commonAncestorContainer;
  const doc = root.ownerDocument;
  if (!doc) return [];
  const boxes: Box[] = [];
  const slice = doc.createRange();
  const measure = (node: Text) => {
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.length;
    if (from >= to || !node.data.slice(from, to).trim()) return;
    slice.setStart(node, from);
    slice.setEnd(node, to);
    for (const rect of slice.getClientRects()) boxes.push(rect);
  };
  if (root.nodeType === Node.TEXT_NODE) {
    measure(root as Text);
  } else {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    // Most gestures start and end in text. Walk only that portion even when
    // the common ancestor contains thousands of PDF.js spans.
    if (
      range.startContainer.nodeType === Node.TEXT_NODE &&
      range.endContainer.nodeType === Node.TEXT_NODE
    ) {
      walker.currentNode = range.startContainer;
      do {
        measure(walker.currentNode as Text);
        if (walker.currentNode === range.endContainer) break;
      } while (walker.nextNode());
    } else {
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (range.intersectsNode(node)) measure(node as Text);
      }
    }
  }
  return boxes;
}

const middle = (r: Rect) => (r[1] + r[3]) / 2;
const height = (r: Rect) => r[3] - r[1];

/** Split overlapping font leading only where two neighbouring rows share x. */
function separateRows(upper: Rect[], lower: Rect[]) {
  if (!upper.length) return;
  // A long upper run may touch several shorter lower runs. Use the original
  // edges to calculate each cut so the line is not shaved again for every gap.
  const bottoms = upper.map((r) => r[1]);
  const tops = lower.map((r) => r[3]);
  let i = 0;
  let j = 0;
  while (i < upper.length && j < lower.length) {
    const a = upper[i];
    const b = lower[j];
    const overlap = tops[j] - bottoms[i];
    if (
      a[0] < b[2] &&
      b[0] < a[2] &&
      overlap > 0 &&
      overlap < Math.min(a[3] - bottoms[i], tops[j] - b[1]) * 0.5
    ) {
      const cut = (bottoms[i] + tops[j]) / 2;
      a[1] = Math.max(a[1], cut);
      b[3] = Math.min(b[3], cut);
    }
    if (a[2] <= b[2]) i++;
    if (b[2] <= a[2]) j++;
  }
}

/**
 * PDF.js may split a line into hundreds of glyphs. Coalesce fragments before
 * enforcing the position budget. Anchor each row to its first baseline so
 * a run of small vertical shifts cannot join two lines. A gutter breaks a run.
 */
function compactRows(rects: Rect[]): Rect[] {
  const output: Rect[] = [];
  let previous: Rect[] = [];
  rects.sort((a, b) => middle(b) - middle(a) || a[0] - b[0]);
  for (let i = 0; i < rects.length; ) {
    const anchor = rects[i++];
    const row = [anchor];
    while (i < rects.length) {
      const next = rects[i];
      const h = Math.min(height(anchor), height(next));
      if (middle(anchor) - middle(next) > h * 0.28) break;
      row.push(next);
      i++;
    }
    row.sort((a, b) => a[0] - b[0]);
    let run = row[0];
    const runs = [run];
    for (let j = 1; j < row.length; j++) {
      const item = row[j];
      const gap = item[0] - run[2];
      // Bridge at most one small word space, never the rest of a short line.
      if (gap > Math.min(4, Math.min(height(run), height(item)) * 0.32)) {
        run = item;
        runs.push(run);
        continue;
      }
      run[1] = Math.min(run[1], item[1]);
      run[2] = Math.max(run[2], item[2]);
      run[3] = Math.max(run[3], item[3]);
    }
    separateRows(previous, runs);
    previous = runs;
    output.push(...runs);
  }
  return output;
}

/** Clip in display space, then let PDF.js account for crop, rotation and UserUnit. */
export function pdfHighlightRects(
  fragments: Box[],
  bounds: Box,
  viewport: SelectionViewport,
): Rect[] {
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  if (width <= 0 || height <= 0) return [];
  const scaleX = viewport.width / width;
  const scaleY = viewport.height / height;
  const point = (x: number, y: number) =>
    viewport.convertToPdfPoint(
      (x - bounds.left) * scaleX,
      (y - bounds.top) * scaleY,
    );
  const rects: Rect[] = [];
  for (const fragment of fragments) {
    const left = Math.max(fragment.left, bounds.left);
    const top = Math.max(fragment.top, bounds.top);
    const right = Math.min(fragment.right, bounds.right);
    const bottom = Math.min(fragment.bottom, bounds.bottom);
    if (!(right > left && bottom > top)) continue;
    const [x1, y1] = point(left, top);
    const [x2, y2] = point(right, bottom);
    if (![x1, y1, x2, y2].every(Number.isFinite) || x1 === x2 || y1 === y2)
      continue;
    rects.push([
      Math.min(x1, x2),
      Math.min(y1, y2),
      Math.max(x1, x2),
      Math.max(y1, y2),
    ]);
  }
  return compactRows(rects);
}

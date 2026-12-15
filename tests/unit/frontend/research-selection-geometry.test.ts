import { describe, expect, it, vi } from "vitest";
import {
  pdfHighlightRects,
  selectedTextBoxes,
} from "@/components/pdf/selection/selection-geometry";

function box(left: number, top: number, right: number, bottom: number) {
  return { left, top, right, bottom };
}
const bounds = box(0, 0, 400, 600);
const normal = {
  width: 400,
  height: 600,
  convertToPdfPoint: (x: number, y: number) => [x, 600 - y],
};
type Fragment = ReturnType<typeof box>;
const project = (...items: Fragment[]) =>
  pdfHighlightRects(items, bounds, normal);

describe("PDF text selection geometry", () => {
  it("drops duplicate glyph runs without extending the first or last line", () => {
    const boxes = [
      box(65, 20, 92, 30),
      box(65, 20, 92, 30),
      box(92.2, 20, 103, 30),
      box(16, 33, 103, 43),
      box(16, 46, 59, 56),
    ];
    const expected = [
      [65, 570, 103, 580],
      [16, 557, 103, 567],
      [16, 544, 59, 554],
    ];
    expect(project(...boxes)).toEqual(expected);
    expect(project(...boxes.reverse())).toEqual(expected);
  });

  it("applies the position limit to rows rather than individual character spans", () => {
    const boxes = Array.from({ length: 480 }, (_, i) => {
      const x = (i % 60) * 6;
      const y = 12 * Math.floor(i / 60);
      return box(x, y, x + 5.9, y + 10);
    });
    const rows = project(...boxes);
    expect(rows).toHaveLength(8);
    expect(rows[7]).toEqual([0, 506, 359.9, 516]);
  });

  it("coalesces a normal word space but leaves a separate column untouched", () => {
    expect(
      project(box(50, 3, 81, 13), box(84, 3, 100, 13), box(117, 3, 178, 13)),
    ).toEqual([
      [50, 587, 100, 597],
      [117, 587, 178, 597],
    ]);
  });

  it("splits shared leading between adjacent lines, leaving the other column alone", () => {
    expect(
      project(
        box(20, 8, 200, 20),
        box(250, 8, 300, 20),
        box(20, 18, 135, 30),
        box(150, 18, 199, 30),
      ),
    ).toEqual([
      [20, 581, 200, 592],
      [250, 580, 300, 592],
      [20, 570, 135, 581],
      [150, 570, 199, 581],
    ]);
  });

  it("keeps thin punctuation and clips edge fragments instead of dropping the line", () => {
    expect(
      project(
        box(-2, -2, 50, 11),
        box(51, 0, 51.45, 11),
        box(11, 12, 11, 22),
        box(7, 592, 89, 604),
        box(405, 16, 440, 30),
        box(NaN, 20, 70, 30),
      ),
    ).toEqual([
      [0, 589, 51.45, 600],
      [7, 0, 89, 8],
    ]);
  });

  it("uses the actual layer size and the viewport's PDF crop offset", () => {
    const convertToPdfPoint = (x: number, y: number) => [22 + x, 608 - y];
    const area = box(15, 35, 815, 1235);
    expect(
      pdfHighlightRects([box(55, 75, 95, 95)], area, {
        ...normal,
        convertToPdfPoint,
      }),
    ).toEqual([[42, 578, 62, 588]]);
  });

  it("maps rotated pages back to PDF coordinates before merging adjacent fragments", () => {
    const rotated = {
      width: 600,
      height: 400,
      convertToPdfPoint: (x: number, y: number) => [y, x],
    };
    expect(
      pdfHighlightRects(
        [box(10, 22, 20, 51), box(10, 51, 20, 76)],
        box(0, 0, 600, 400),
        rotated,
      ),
    ).toEqual([[22, 10, 76, 20]]);
  });

  it("never writes invalid coordinates for an unmounted text layer", () => {
    expect(
      pdfHighlightRects([box(1, 2, 3, 4)], box(0, 0, 0, 0), normal),
    ).toEqual([]);
  });

  it("visits only selected leaves, excluding span wrappers and unrelated siblings", () => {
    const nodes = ["outside", "take hyper-", "  ", "parameter here", "after"].map(
      (data) => ({ data, length: data.length, nodeType: 3 }),
    );
    const fragments = [box(30, 5, 61, 15), box(4, 17, 56, 27)];
    const slice = {
      setStart: vi.fn(),
      setEnd: vi.fn(),
      getClientRects: vi
        .fn()
        .mockReturnValueOnce([fragments[0]])
        .mockReturnValueOnce([fragments[1]]),
    };
    const walker = {
      currentNode: nodes[0],
      nextNode() {
        this.currentNode = nodes[nodes.indexOf(this.currentNode) + 1];
        return this.currentNode;
      },
    };
    const range = {
      commonAncestorContainer: {
        nodeType: 1,
        ownerDocument: {
          createRange: () => slice,
          createTreeWalker: () => walker,
        },
      },
      startContainer: nodes[1],
      startOffset: 5,
      endContainer: nodes[3],
      endOffset: 9,
    };
    vi.stubGlobal("Node", { TEXT_NODE: 3 });
    vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
    try {
      expect(selectedTextBoxes(range as unknown as Range)).toEqual(fragments);
      expect(walker.currentNode).toBe(nodes[3]);
      expect(slice.setStart.mock.calls).toEqual([
        [nodes[1], 5],
        [nodes[3], 0],
      ]);
      expect(slice.setEnd.mock.calls).toEqual([
        [nodes[1], 11],
        [nodes[3], 9],
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

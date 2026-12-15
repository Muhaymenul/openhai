import type { ResearchPaper, ResearchSelection } from "@/lib/research/types";
import type { PaperDetail } from "../api";
import { readPdfSelection } from "../reader-context";

const pending = new WeakMap<HTMLDivElement, ReturnType<typeof setTimeout>>();

/** Capture before a quick focus change, then allow the browser to finish selection. */
export function captureReaderSelection(
  root: HTMLDivElement,
  detail: PaperDetail | null,
  paper: ResearchPaper,
  onSelection: (selection: ResearchSelection | null) => void,
  onInvalid: (message: string) => void,
) {
  // A rapid second gesture supersedes the previous browser-settle callback.
  clearTimeout(pending.get(root));
  pending.delete(root);
  const selecting = () =>
    root
      .querySelector("[data-pdf-edit-mode]")
      ?.getAttribute("data-pdf-edit-mode") === "select";
  if (!selecting()) {
    onSelection(null);
    return;
  }
  let invalid = "";
  const immediate = readPdfSelection(root, detail, paper, (message) => {
    invalid = message;
  });
  if (invalid) {
    onInvalid(invalid);
    onSelection(null);
    return;
  }
  if (immediate) onSelection(immediate);
  const selection = window.getSelection();
  const anchor = selection?.anchorNode;
  const start = selection?.anchorOffset;
  const focus = selection?.focusNode;
  const end = selection?.focusOffset;
  const retry = setTimeout(() => {
    pending.delete(root);
    if (!root.isConnected || !selecting()) return;
    const current = window.getSelection();
    // Avoid a second layout pass over every selected glyph after pointerup.
    if (
      immediate?.rects?.length &&
      current?.rangeCount === 1 &&
      current.anchorNode === anchor &&
      current.anchorOffset === start &&
      current.focusNode === focus &&
      current.focusOffset === end
    )
      return;
    const active = document.activeElement;
    // Clicking the question field must not erase the passage just captured.
    if (
      active instanceof HTMLElement &&
      !root.contains(active) &&
      active.matches('input,textarea,[contenteditable="true"]')
    )
      return;
    onSelection(readPdfSelection(root, detail, paper, onInvalid));
  }, 0);
  pending.set(root, retry);
}

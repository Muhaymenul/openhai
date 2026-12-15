import { useEffect, useEffectEvent, type RefObject } from "react";

/** Listen through pointer release even when a drag ends over the page gutter. */
export function useSelectionGesture(
  root: RefObject<HTMLDivElement | null>,
  capture: (mouseDrag: boolean) => void,
) {
  const finish = useEffectEvent(capture);
  useEffect(() => {
    const viewer = root.current;
    if (!viewer) return;
    const doc = viewer.ownerDocument;
    let pointer: number | undefined;
    let touch = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const insidePage = (target: EventTarget | null) =>
      target instanceof Element && viewer.contains(target) && !!target.closest(".page");
    const hasPassage = () => {
      const sel = doc.getSelection();
      return !!sel?.anchorNode && !sel.isCollapsed && viewer.contains(sel.anchorNode);
    };
    const down = (event: PointerEvent) => {
      if (!event.isPrimary) return;
      clearTimeout(settle);
      touch = event.pointerType === "touch";
      pointer = event.button === 0 && insidePage(event.target)
        ? event.pointerId
        : undefined;
    };
    const up = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      pointer = undefined;
      if (insidePage(event.target) || hasPassage())
        finish(event.pointerType === "mouse" && hasPassage());
    };
    const cancel = (event: PointerEvent) => {
      if (pointer === event.pointerId) pointer = undefined;
    };
    // Native touch selection handles can move after pointerup or pointercancel.
    // Do not measure glyphs at each intermediate position during a drag.
    const change = () => {
      if (!touch || pointer !== undefined) return;
      clearTimeout(settle);
      if (hasPassage())
        settle = setTimeout(() => {
          if (pointer === undefined && hasPassage()) finish(false);
        }, 100);
    };
    doc.addEventListener("pointerdown", down, true);
    doc.addEventListener("pointerup", up, true);
    doc.addEventListener("pointercancel", cancel, true);
    doc.addEventListener("selectionchange", change);
    return () => {
      clearTimeout(settle);
      doc.removeEventListener("pointerdown", down, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", cancel, true);
      doc.removeEventListener("selectionchange", change);
    };
  }, [root]);
}

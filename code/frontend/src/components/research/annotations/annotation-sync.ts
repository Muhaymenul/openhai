import type {
  ResearchAnnotation,
  ResearchPaper,
  ResearchSelection,
} from "@/lib/research/types";
import { postJson, type PaperDetail } from "../api";

export interface SavedAnnotation {
  annotation: ResearchAnnotation;
  paper: ResearchPaper;
  created: boolean;
}

export async function submitAnnotation(
  request: Record<string, unknown>,
): Promise<SavedAnnotation> {
  const result = await postJson<SavedAnnotation>("/annotations", request);
  if (
    !result?.annotation?.id ||
    !result.paper?.pdfEtag ||
    result.paper.id !== request.paperId ||
    result.annotation.paperId !== request.paperId
  )
    throw new TypeError("批注回执不完整，请重试核对。");
  return result;
}

export function highlightRequest(
  paper: ResearchPaper,
  selection: ResearchSelection,
  color: string,
) {
  return {
    paperId: paper.id,
    page: selection.page,
    text: selection.text,
    quote: selection.quote,
    rects: selection.rects,
    contentRevision: selection.contentRevision,
    pdfEtag: paper.pdfEtag,
    kind: "highlight",
    color,
    comment: "",
    actionId: crypto.randomUUID(),
  };
}

/** Only a single, confirmed append can skip reloading the full paper.
 * Other changes may rewrite several existing PDF marks during reconciliation. */
export function mergeAnnotation(
  current: PaperDetail | null,
  { annotation, paper, created }: SavedAnnotation,
): PaperDetail | null {
  if (
    !current ||
    paper.id !== current.paper.id ||
    annotation.paperId !== paper.id ||
    !annotation.pdfSaved ||
    !paper.pdfEtag ||
    paper.contentRevision !== current.paper.contentRevision ||
    annotation.contentRevision !== paper.contentRevision
  )
    return null;
  const existing = current.annotations.find(
    (item) => item.id === annotation.id,
  );
  if (existing) {
    return paper.pdfEtag === current.paper.pdfEtag &&
      paper.version === current.paper.version &&
      existing.version === annotation.version
      ? current
      : null;
  }
  if (
    !created ||
    annotation.version !== 1 ||
    paper.version !== current.paper.version + 1 ||
    current.paper.pdfEtag === paper.pdfEtag
  )
    return null;
  return {
    ...current,
    paper,
    annotations: [...current.annotations, annotation],
  };
}

export function newestDetail(
  current: PaperDetail | null,
  incoming: PaperDetail,
) {
  // An older GET may finish after a POST accepted by this reader.
  if (
    current?.paper.id === incoming.paper.id &&
    current.paper.version > incoming.paper.version
  )
    return current;
  return incoming;
}

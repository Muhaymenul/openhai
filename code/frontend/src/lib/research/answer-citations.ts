import { workspaceCitationTarget } from "@/components/research/study/workspace-links";
import type { buildResearchContext } from "./context-scope";
import type { ResearchRun, ResearchSourceDocument } from "./types";

type PageScope = NonNullable<ResearchRun["answerPageScope"]>;

/** Keep page numbers, never a second copy of the paper. Only pages available
 * in the prompt or the bounded tool pool are candidates for source links.
 * This checks location, not whether a passage entails the model's claim. */
export function answerPageScope(
  context: ReturnType<typeof buildResearchContext>,
  documents: ResearchSourceDocument[] = [],
): PageScope {
  const available = new Map<string, Set<number>>();
  const primary = new Set(context.provided_pages);
  available.set(context.document_id, primary);
  if (context.selection?.text?.trim()) primary.add(context.selection.page);
  for (const related of context.related_papers)
    available.set(related.document_id, new Set());
  for (const document of [...context.related_papers, ...documents]) {
    const pages = available.get(document.document_id);
    if (!pages) continue;
    for (const { page, text } of document.pages) {
      if (text.trim()) pages.add(page);
    }
  }
  return Array.from(available, ([paperId, pages]) => ({
    paperId,
    pages: [...pages],
  }));
}

// Consume the entire link before parsing page markers. A label like [p.2]
// on a link to a different document must never become a primary-paper cite.
const citation =
  /\[([^\[\]\r\n]+)\]\(([^()\s]+)\)|第\s*(\d+)\s*页|\[p\.?\s*(\d+)\]|\(p\.?\s*(\d+)\)/gi;

export function checkAnswerCitations(
  answer: string,
  run: Pick<ResearchRun, "paperId" | "answerPageScope">,
): string {
  // Historical runs have no reliable snapshot. Do not infer it from the
  // library's current state or from the model's own links.
  if (!answer || !run.answerPageScope) return answer;
  const available = new Map(
    run.answerPageScope.map(
      ({ paperId, pages }) => [paperId, new Set(pages)] as const,
    ),
  );
  return answer.replace(citation, (match, label, href, cn, square, round) => {
    if (href) {
      if (!/^(?:\/workspace\?|https?:\/\/workspace\/?\?)/i.test(href))
        return match;
      const target = workspaceCitationTarget(href);
      if (target && available.get(target.paperId)?.has(target.page))
        return match;
      // Keep descriptive text, but disable the link and any page-like label.
      const text = String(label).replace(
        /第\s*(\d+)\s*页|\(p\.?\s*(\d+)\)/gi,
        (_, page, other) => "页码 " + (page || other),
      );
      return text + "（来源未在本次材料中定位，请核对原文）";
    }
    const page = cn || square || round;
    return available.get(run.paperId)?.has(Number(page))
      ? match
      : "（页码 " + page + " 未在本次材料中定位，请核对原文）";
  });
}

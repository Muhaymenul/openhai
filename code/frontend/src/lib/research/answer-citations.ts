import { workspaceCitationTarget } from "@/components/research/study/workspace-links";
import type { buildResearchContext } from "./context-scope";
import type { ResearchRun, ResearchSourceDocument } from "./types";

// Only exact-name lookups for a particular fact are eligible. A paraphrase,
// a comparison, or an ordinary question about a concept still goes to the model.
export function missingQuotedFact(question: string, materials: string) {
  const text = question.normalize("NFKC");
  if (
    /^\s*\[/u.test(text) ||
    /如果|假设|假如|假定|设想|举例|虚构|推测|估算|计算|对比|比较|翻译|改写|别称|又名|简称|同义|例如|比如/u.test(text)
  )
    return false;
  const quoted = [
    ...text.matchAll(/“([^”\n]+)”|「([^」\n]+)」|『([^』\n]+)』|"([^"\n]+)"|‘([^’\n]+)’/gu),
  ];
  if (quoted.length !== 1) return false;
  const name = quoted[0].slice(1).find(Boolean)?.trim();
  if (!name || !/^[\p{L}\p{N} .·\-–—]{4,64}$/u.test(name)) return false;
  const query = text.replace(quoted[0][0], "").replace(/\s+/gu, "");
  if (
    !/多少|几(?:人|个|年|岁|次|名|例|所|月|天|组|页|位|倍|项)|哪一?年|数值|具体数据|百分比|样本量|平均值|均值|比率|比例|金额|数量|哪一?页|何处|出处/u.test(query) ||
    !/依据|原文|本文|该文|文中|论文|文章|文献|本研究|作者|提到|提及|所称|出处|页码|引用|哪一?页/u.test(query)
  )
    return false;
  const compact = (s: string) =>
    s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const key = compact(name);
  const stem = key.replace(/(?:项目|计划|工程|试点|研究|队列|基金|实验|模型|方案)$/u, "");
  if (
    key.length < 4 ||
    !/\p{L}/u.test(key) ||
    (stem === key && !/所称|名为|称为|提及|提到|项目|计划|工程|队列|研究对象|实验组|试点|名叫/u.test(query))
  )
    return false;
  // Search exactly the server-selected input (not the user's question,
  // unrelated library items or earlier conversations). Ignore PDF line wraps.
  const supplied = compact(materials.replace(/\\[nrt]|\[p\.\d+\]/gu, ""));
  return !supplied.includes(key) && (stem.length < 3 || !supplied.includes(stem));
}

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

// Normalize only explicit English locators in single-document prose. Keep
// punctuation and list separators, and let the same page validator below
// decide each reference. Skip Markdown code, links, URLs and page ranges.
const englishPages =
  /\x60\x60\x60[\s\S]*?(?:\x60\x60\x60|$)|~~~[\s\S]*?(?:~~~|$)|\x60[^\x60\n]*(?:\x60|$)|\[[^\]\n]*\](?:\([^\n)]*\))?|https?:\/\/\S+|(?<![\w.\/#-])((?:pages?|(?<!\()pp?\.)[ \t]+)(\d{1,6}(?:(?:,[ \t]+(?:and[ \t]+)?|[ \t]+(?:and|&)[ \t]+)\d{1,6})*)(?![\w%]|[.,]\d|[ \t]*[-–—][ \t]*\d)/gi;

function normalizePageList(answer: string) {
  return answer.replace(englishPages, (match, prefix, list) => {
    if (!prefix || /(?:^|\D)(?:19|20)\d{2}(?!\d)/u.test(list)) return match;
    return prefix + String(list).replace(/\d+/g, (n) => "[p." + n + "]");
  });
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
  if (available.size === 1 && available.has(run.paperId))
    answer = normalizePageList(answer);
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

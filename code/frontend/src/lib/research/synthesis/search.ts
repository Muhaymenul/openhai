import type { ResearchPaper, ResearchPage } from "../types";
import type { Hit, Study, Synthesis } from "./types";
import { deriveClues } from "./clues";

// Short, transparent query expansion. No corpus or search history is cached across users.
const glossary = [
  [
    "形成性评价",
    "形成性评估",
    "formative assessment",
    "assessment for learning",
  ],
  ["反馈", "回馈", "feedback"],
  [
    "自我调节学习",
    "自我调控学习",
    "self-regulated learning",
    "self regulated learning",
    "srl",
  ],
  ["学习动机", "learning motivation", "academic motivation"],
  ["学习投入", "学习参与度", "student engagement", "learning engagement"],
  ["认知负荷", "cognitive load"],
  ["学习成绩", "学业成绩", "academic achievement", "academic performance"],
  ["元认知", "metacognition", "metacognitive"],
  ["自主学习", "self-directed learning", "learner autonomy"],
  ["学习日志", "learning journal", "learning diary"],
  ["设计型研究", "基于设计的研究", "design-based research"],
  ["人工智能", "artificial intelligence", "ai"],
  ["同伴互评", "同伴评价", "peer assessment", "peer review"],
  ["建构主义", "constructivism", "constructivist"],
  ["协作学习", "合作学习", "collaborative learning", "cooperative learning"],
];
const stop = new Set(
  "如何 哪些 什么 文献 是否 研究 有关 之间 以及 关于 影响 分析 关系 evidence this that how does from on with what the and are for of in to by is or".split(
    " ",
  ),
);
const words = new Intl.Segmenter("zh-CN", { granularity: "word" });
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u00ad\u200b\ufeff]/g, "")
    .replace(/([a-z])[-‐]\s*\n\s*(?=[a-z])/g, "$1")
    .replace(/([\p{Script=Han}])\s+(?=\p{Script=Han})/gu, "$1")
    .replace(/\s+/g, " ")
    .trim();

function contains(text: string, word: string) {
  if (!/^[a-z0-9]+$/.test(word)) return text.includes(word);
  // Bound acronyms such as AI and SRL. Terms in this branch are alphanumeric.
  return new RegExp("\\b" + word + "\\b").test(text);
}

export function expandTerms(question: string): string[][] {
  const input = normalize(question);
  let rest = input;
  const groups = glossary.filter((variants) => {
    const match = variants.find((term) => contains(input, term));
    if (!match) return false;
    rest = rest.replaceAll(match, " ");
    return true;
  });
  for (const { segment, isWordLike } of words.segment(rest)) {
    if (groups.length >= 10) break;
    if (
      isWordLike &&
      segment.length > 1 &&
      !stop.has(segment) &&
      !groups.some((group) => group.includes(segment))
    )
      groups.push([segment]);
  }
  return groups.length ? groups.slice(0, 10) : [[input]];
}

export const MAX_STUDIES = 40;
const MAX_CHARS = 120_000;
const MAX_PAGES = 400;
const MAX_HITS = 3;
const MAX_RESULTS = 12;

function* passages(text: string) {
  // Preserve literal substrings for server-side quote and revision validation.
  for (const sentence of text.split(
    /(?<=[。！？；])|(?<=[.!?;])\s+|\n\s*\n/u,
  )) {
    for (let i = 0; i < sentence.length; i += 260) {
      const quote = sentence.slice(i, i + 360).trim();
      if (quote) yield quote;
      if (i + 360 >= sentence.length) break;
    }
  }
}

export function synthesize(
  query: string,
  papers: ResearchPaper[],
  read: (paper: ResearchPaper) => ResearchPage[],
  priority?: Map<string, number>,
): Synthesis {
  const question = query.trim();
  const full = normalize(question);
  const groups = expandTerms(question);
  const terms = groups.map(([term]) => term);
  const visible = papers.filter((p) => !p.trashedAt);
  let truncated = 0,
    noText = 0;
  const samples = new Set<string>();
  const results: Study[] = [];
  const ranked = new Map(
    Array.from(priority?.keys() ?? [], (id, index) => [id, index] as const),
  );
  // Index hits first. Fill gaps using matches in the topic, title and tags.
  const candidates = visible
    .map((paper) => {
      const meta = normalize(
        [paper.title, paper.topic, ...paper.tags].join(" "),
      );
      const boost = groups.filter((variants) =>
        variants.some((v) => contains(meta, v)),
      ).length;
      return { paper, boost, rank: ranked.get(paper.id) ?? MAX_STUDIES };
    })
    .sort((a, b) => a.rank - b.rank || b.boost - a.boost)
    .slice(0, MAX_STUDIES);
  for (const { paper, boost } of candidates) {
    const pages = read(paper);
    let left = MAX_CHARS,
      readable = false,
      clipped = pages.length > MAX_PAGES;
    const hits: Hit[] = [];
    const first = priority?.get(paper.id);
    const preferred = first
      ? pages.find((page) => page.page === first)
      : undefined;
    const selected = pages.slice(0, MAX_PAGES);
    if (preferred) {
      const position = selected.indexOf(preferred);
      if (position >= 0) selected.splice(position, 1);
      else selected.pop();
      selected.unshift(preferred);
    }
    for (const page of selected) {
      if (
        page.page < 1 ||
        page.page > paper.pageCount ||
        !Number.isInteger(page.page)
      )
        continue;
      if (page.text.length > left) clipped = true;
      if (!left) break;
      const text = page.text.slice(0, left);
      left -= text.length;
      if (!text.trim()) continue;
      readable = true;
      if (/合成功能测试材料|原创演示材料|合成示例研究/.test(text))
        samples.add(paper.id);
      for (const quote of passages(text)) {
        const plain = normalize(quote);
        const matches = groups.filter((variants) =>
          variants.some((v) => contains(plain, v)),
        );
        if (!matches.length || !full) continue;
        // Score coverage first, then literal phrase, outcome wording and metadata.
        const score =
          matches.length * 8 +
          (contains(plain, full) ? 4 : 0) +
          (/结果|表明|提高|显著|理论|发现|theory|significant|results?|found/i.test(
            plain,
          )
            ? 2
            : 0) +
          Math.min(2, boost);
        if (hits.length === MAX_HITS && hits[MAX_HITS - 1].score >= score)
          continue;
        if (hits.some((hit) => hit.source.quote === quote)) continue;
        hits.push({
          terms: matches.map(([term]) => term),
          score,
          source: {
            paperId: paper.id,
            page: page.page,
            quote,
            title: paper.title.slice(0, 500),
            contentRevision: paper.contentRevision,
          },
        });
        hits.sort((a, b) => b.score - a.score);
        if (hits.length > MAX_HITS) hits.pop();
      }
    }
    if (clipped) truncated++;
    if (!readable) noText++;
    if (hits.length)
      results.push({
        id: paper.id,
        title: paper.title.slice(0, 500),
        authors: paper.authors.slice(0, 300),
        year: /^(?:1[0-9]{3}|20[0-9]{2})$/.test(paper.year)
          ? Number(paper.year)
          : null,
        hits,
      });
  }
  const studies = results
    .sort((a, b) => b.hits[0].score - a.hits[0].score)
    .slice(0, MAX_RESULTS);
  return {
    question,
    terms,
    total: visible.length,
    scanned: candidates.length,
    indexed: !!priority,
    matched: results.length,
    truncated,
    noText,
    studies,
    clues: deriveClues(studies),
    demonstration: studies.some((item) => samples.has(item.id)),
  };
}

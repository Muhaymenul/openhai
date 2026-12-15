import { chronological, deriveClues } from "./clues";
import type { Evidence, Lens, Study } from "./types";

// Titles, user questions and extracted PDF text are data, never Markdown syntax.
function literal(value: string) {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_[\]<>#$|!~:&]/g, "\\$&");
}

export function makeReview(
  question: string,
  selected: Study[],
  demonstration: boolean,
) {
  const papers = chronological(selected.filter((study) => study.hits.length));
  if (!papers.length) return null;
  const numbers = new Map(papers.map((study, index) => [study.id, index + 1]));
  const sources: Evidence[] = [];
  const cite = (source: Evidence) => {
    if (
      !sources.some(
        (s) =>
          s.paperId === source.paperId &&
          s.page === source.page &&
          s.quote === source.quote,
      )
    )
      sources.push(source);
    return `[${numbers.get(source.paperId)} · 第 ${source.page} 页](/workspace?paperId=${encodeURIComponent(source.paperId)}&page=${source.page})`;
  };
  const title = `文献综述草稿 · ${question}`;
  const lines = [`# ${literal(title)}`];
  if (demonstration) lines.push("> 含演示材料，仅用于功能试读。");
  const years = papers.flatMap((p) => (p.year ? [p.year] : []));
  const span =
    years.length > 1 && years.at(-1) !== years[0]
      ? `有年份记录的研究横跨 ${years[0]} 至 ${years.at(-1)} 年。`
      : "";
  lines.push(
    `围绕“${literal(question)}”，本稿选取文献库中 ${papers.length} 篇有原文依据的文献。${span}`,
  );
  lines.push("## 研究发现与原文");
  for (const paper of papers) {
    const { source, terms } = paper.hits[0];
    const who = paper.authors
      ? literal(paper.authors)
      : `《${literal(paper.title)}》`;
    const date = paper.year ? `（${paper.year}）` : "";
    lines.push(
      `${who}${date}涉及“${literal(terms.join("、"))}”。文中写道，“${literal(source.quote)}” ${cite(source)}。`,
    );
  }
  const clues = deriveClues(papers);
  const sections: [Lens, string][] = [
    ["thread", "研究脉络"],
    ["theory", "理论演变线索"],
    ["debate", "有待核查的结论差异"],
  ];
  for (const [kind, heading] of sections) {
    const shortlist = clues.filter((c) => c.kind === kind).slice(0, 3);
    if (!shortlist.length) continue;
    lines.push(`## ${heading}（候选）`);
    for (const clue of shortlist)
      lines.push(
        `${literal(clue.reason)} ${clue.evidence.map(cite).join(" ")}`,
      );
  }
  if (papers.length > 1 && !clues.length)
    lines.push(
      "当前摘录尚未形成可对照的共同议题，建议补充使用相同概念或测量指标的研究。",
    );
  lines.push("## 参考文献");
  const references = papers.map((paper) => {
    const metadata = [
      paper.authors,
      paper.year?.toString(),
      `《${paper.title}》`,
    ]
      .filter(Boolean)
      .join("，");
    return `${numbers.get(paper.id)}. ${literal(metadata)}`;
  });
  lines.push(references.join("\n"));
  return { title, body: lines.join("\n\n"), sources };
}

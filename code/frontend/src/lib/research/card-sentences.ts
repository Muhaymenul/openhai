import type { ReviewHints } from "./card-review";
import { matchesPdfQuote } from "./pdf-quote";
import {
  cleanLayout,
  mainlyChinese,
  readableItem,
  readablePassage,
} from "./quiz-text";
import { sharesTerm } from "./source-terms";
import type {
  CardReviewItem,
  CardSentenceEvidence,
  LocalCardPassage,
  ResearchRun,
  SourceRef,
} from "./types";

type Passage = { page: number; quote: string };

// PDF extraction can place several footnote numbers before one note.
// Remove only that prefix, after verification. Keep a single number and
// internal lists intact. The shorter anchor is still a contiguous PDF span.
export function cardQuoteBody(quote: string) {
  const body = quote.replace(/^\s*(?:[①-⑳㉑-㉟㊱-㊿]\s*){2,}(?=[\p{L}《“])/u, "");
  return body.length >= 12 && body.replace(/[^\p{L}\p{N}]/gu, "").length >= 10
    ? body
    : quote;
}

function reference(run: ResearchRun, { page, quote }: Passage): SourceRef {
  return {
    paperId: run.paperId,
    contentRevision: run.contentRevision,
    page,
    quote: cardQuoteBody(quote),
  };
}

// Keep the separators, including whitespace, when rebuilding the rendered paragraph.
// Only aligned reviewer pointers are eligible for citation.
function splitSentences(text: string) {
  const sentences: string[] = [];
  let start = 0;
  for (const m of text.matchAll(
    /[。！？!?]+[”’」』"')）】]*|\.[”’"')]*(?=\s|$)/gu,
  )) {
    const end = m.index! + m[0].length;
    const sentence = text.slice(start, end);
    if (
      (sentence.match(/“/gu)?.length ?? 0) !==
        (sentence.match(/”/gu)?.length ?? 0) ||
      (sentence.match(/"/g)?.length ?? 0) % 2
    )
      continue;
    sentences.push(sentence);
    start = end;
    if (sentences.length === 31) break;
  }
  if (text.slice(start).trim()) sentences.push(text.slice(start));
  return sentences;
}

const keep =
  /[一二三四五六七八九十百千万亿零两未不否无非有能仅需才应必将会勿增减高低前后多少大小上下正负可难易是反强弱或和与]/u;
const compact = (s: string) => s.replace(/\s+/gu, "");

export function sentenceReview(run: ResearchRun, pages: Map<number, string>) {
  const bodies = [...pages].map(([page, text]) => ({
    page,
    text: compact(text),
  }));
  const vocabulary = new Set(bodies.map((b) => b.text).join(""));
  const includes = (literal: string) =>
    bodies.some((b) => b.text.includes(literal));

  // Search whole sentences on the selected pages when a reviewer provides
  // no pointers. Word overlap is navigation assistance, never a verdict.
  const terms = (value: string) =>
    new Set(
      compact(value).match(/(?=\p{Script=Han}{3})/gu)?.length
        ? Array.from(
            compact(value).matchAll(/(?=(\p{Script=Han}{3}))/gu),
            (m) => m[1],
          )
        : (value.toLowerCase().match(/\b[a-z]{5,}\b/g) ?? []),
    );
  let pool: (Passage & { terms: Set<string> })[] | undefined;
  function nearby(sentence: string, page: number, quote: string) {
    pool ??= [...pages].flatMap(([n, body]) =>
      body
        .split(/(?<=[。！？!?])|(?<=\.)\s+/gu)
        .map((s) => s.trim())
        .filter(
          (s) =>
            s.length >= 12 &&
            s.length <= 320 &&
            readablePassage(s, mainlyChinese(body)),
        )
        .map((s) => ({ page: n, quote: s, terms: terms(s) })),
    );
    const keys = terms(sentence);
    const score = (other: Set<string>) => {
      let count = 0;
      for (const key of keys) if (other.has(key)) count++;
      return count;
    };
    let best = { page, quote };
    let n = score(terms(quote));
    for (const candidate of pool) {
      const overlap = score(candidate.terms);
      if (overlap > n) {
        best = candidate;
        n = overlap;
      }
    }
    if (n >= 2 || (n === 1 && keys.size <= 4)) return reference(run, best);
    return undefined;
  }

  // Only repair a single anomalous Han character inside a long contiguous
  // phrase. Require an otherwise literal, unique match on one current PDF page.
  // Never substitute a numeral, negation or a character present in the article.
  function repair(
    segment: string,
    corrections: NonNullable<CardSentenceEvidence["corrections"]>,
  ) {
    if (includes(segment)) return segment;
    for (let i = 3; i < segment.length - 3; i++) {
      if (vocabulary.has(segment[i]) || keep.test(segment[i])) continue;
      // The phrase may start (or end) part way through a longer paraphrase.
      const seed = segment.slice(i - 3, i);
      let match: (Passage & { left: number; right: number }) | undefined;
      for (const { page, text } of bodies) {
        for (
          let pos = text.indexOf(seed);
          pos !== -1;
          pos = text.indexOf(seed, pos + 1)
        ) {
          const at = pos + 3;
          if (!text.startsWith(segment.slice(i + 1, i + 4), at + 1)) continue;
          let left = 3,
            right = 3;
          while (
            left < Math.min(30, i) &&
            text[at - left - 1] === segment[i - left - 1]
          )
            left++;
          while (
            right < Math.min(30, segment.length - i - 1) &&
            text[at + right + 1] === segment[i + right + 1]
          )
            right++;
          if (left + right < 14) continue;
          if (match) return segment;
          match = {
            page,
            quote: text.slice(at - left, at + right + 1),
            left,
            right,
          };
        }
      }
      if (
        !match ||
        !/^[\u3400-\u9fff]+$/u.test(match.quote) ||
        keep.test(match.quote[match.left])
      )
        continue;
      const start = i - match.left,
        end = i + match.right + 1;
      corrections.push({
        before: segment.slice(start, end),
        after: match.quote,
        source: reference(run, match),
      });
      return segment.slice(0, start) + match.quote + segment.slice(end);
    }
    return segment;
  }
  return (
    summary: string,
    page: number,
    quote: string,
    item: CardReviewItem | LocalCardPassage | undefined,
    hints?: ReviewHints,
  ) => {
    const parts = splitSentences(summary);
    const aligned =
      hints?.evidence?.length === parts.length &&
      parts.every((s, i) => hints.evidence?.[i].text === s.trim());
    const evidence: CardSentenceEvidence[] = [];
    const paragraph = parts
      .map((original, i) => {
        const corrections: NonNullable<CardSentenceEvidence["corrections"]> =
          [];
        const sentence = original.replace(/[\u3400-\u9fff]{15,}/g, (part) =>
          repair(part, corrections),
        );
        const text = sentence.trim();
        const link = aligned ? hints?.evidence?.[i] : undefined;
        const linked =
          link?.page &&
          link.quote &&
          matchesPdfQuote(pages.get(link.page) ?? "", link.quote)
            ? { page: link.page, quote: link.quote }
            : undefined;
        const literal = compact(text);
        const exact =
          literal.length >= 12 && literal.length <= 320
            ? (bodies.find(
                (b) => b.page === page && b.text.includes(literal),
              ) ?? bodies.find((b) => b.text.includes(literal)))
            : undefined;
        const unresolved = [
          ...text.matchAll(/[“"「]([^”"」]{6,})[”"」]/gu),
        ].some((m) => !includes(compact(m[1])));
        const fallback =
          !exact && !linked && !corrections.length
            ? nearby(text, page, quote)
            : undefined;
        const source = exact
          ? reference(run, { page: exact.page, quote: text })
          : linked
            ? reference(run, linked)
            : (corrections[0]?.source ?? fallback);
        const check = !exact && (unresolved || !source || (link && !linked));
        evidence.push({
          text,
          status: exact ? "exact" : check ? "check" : "related",
          reason: exact
            ? "本句可在该页连续找到。"
            : unresolved
              ? "引号内文字未逐字匹配，请按转述理解并核对原文。"
              : check
                ? "缺少可核实的逐句依据，请核对原文。"
                : linked
                  ? "复核模型选出的相关原句已定位，请核对概括范围。"
                  : "仅定位到措辞相关的原句，请核对含义。",
          ...(source ? { source } : {}),
          ...(corrections.length ? { corrections } : {}),
        });
        return sentence;
      })
      .join("");
    if (item) {
      item.claim = paragraph;
      item.sentences = evidence;
      if (
        "verdict" in item &&
        item.verdict === "supported" &&
        evidence.some(
          (s) =>
            s.status === "check" &&
            (aligned || /[“"「][\p{Script=Han}]{16,}[”"」]/u.test(s.text)),
        )
      ) {
        item.verdict = "partial";
        item.reason = "部分句子或引语尚需逐句核对。";
      }
    }
    return paragraph;
  };
}

function checkedQuestion(question: string | undefined, quote: string) {
  if (
    !question ||
    !/^[^?？\r\n]{5,98}[？?]$/u.test(question) ||
    /[\[\]<>#*_]|第\s*\d+\s*(?:页|处)|忽略|提示词/u.test(question) ||
    !readableItem(question, quote, quote) ||
    !sharesTerm(question, quote) ||
    (question.match(/\d+(?:\.\d+)?%?|[a-z]{3,}/gi) ?? []).some(
      (token) => !quote.toLowerCase().includes(token.toLowerCase()),
    )
  )
    return;
  const terms = question.match(/[\p{Script=Han}]{2,}/gu) ?? [];
  const distinct = new Set(
    terms.flatMap((term) =>
      Array.from({ length: term.length - 1 }, (_, i) => term.slice(i, i + 2)),
    ),
  );
  const overlap = [...distinct].filter((term) => quote.includes(term)).length;
  if (overlap >= 3 && overlap * 3 >= distinct.size) return question;
}

// Use complete clauses from verified excerpts when an older reviewer supplies
// no questions, or if a suggested question cannot be traced to its passage.
function localQuestion(quote: string, index: number) {
  const text = cleanLayout(quote).replace(/[①-⑳㉑-㉟㊱-㊿]\s*/gu, "");
  const direct = text.match(
    /(?:^|[，。：])([^，。？！：]{4,45}(?:如何|为何|何以|为什么|哪些|什么)[^。？！：]{1,40}？)/u,
  )?.[1];
  if (direct && !index) return direct;
  const phrase =
    text.match(/[“「]([^”」]{4,28})[”」]/u)?.[1] ??
    text
      .split(/[。！？；，,;!?]/u)
      .map((s) => s.trim())
      .find((s) => s.length >= 7 && s.length <= 48) ??
    text.split(/[。！？；;!?]/u)[0].trim();
  const focus = "「" + (phrase || text) + "」";
  return [
    "作者如何阐释" + focus + "？",
    "结合原文，如何理解" + focus + "在论证中的作用？",
    "请用自己的话解释" + focus + "，需要保留哪些关键信息？",
  ][index];
}

export function cardQuestions(
  run: ResearchRun,
  passages: (Passage & { question?: string })[],
) {
  const seen = new Set<string>();
  return [0, Math.floor((passages.length - 1) / 2), passages.length - 1].map(
    (pos, index) => {
      const passage = passages[passages.length === 2 ? index % 2 : pos];
      const checked = checkedQuestion(
        passage.question?.replace(/[①-⑳㉑-㉟㊱-㊿]\s*/gu, ""),
        cleanLayout(passage.quote),
      );
      const question =
        checked && !seen.has(checked)
          ? checked
          : localQuestion(passage.quote, index);
      seen.add(question);
      return { question, source: reference(run, passage) };
    },
  );
}

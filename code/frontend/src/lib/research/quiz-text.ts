/** Layout and readability checks for model input, returned items and local
 * recovery. Never edit the paper or replace its original page numbering. */
const hanCount = (s: string) => s.match(/\p{Script=Han}/gu)?.length ?? 0;
const latinCount = (s: string) => s.match(/[A-Za-z]/g)?.length ?? 0;
const pageNumber = /^(?:[·•—\-–\s]*\d{1,5}[·•—\-–\s]*|第\s*\d+\s*页)$/u;
const bibliography =
  /(?:^|\n)[ \t]*(?:参考文献|引用文献|参考书目|references|bibliography)[：: \t]*(?:\n|$|\[\d+\])/iu;

export function mainlyChinese(text: string) {
  const han = hanCount(text);
  return han >= 8 && han * 3 >= latinCount(text);
}

export function cleanLayout(text: string) {
  return text
    .replace(/[Ａ-Ｚａ-ｚ０-９ﬀ-ﬆ]/gu, (char) => char.normalize("NFKC"))
    .replace(/[\u00ad\u200b\ufeff]/gu, "")
    .replace(/([a-z]{2,})[-‐][ \t]*[\r\n]+[ \t]*(?=[a-z]{2,})/g, "$1")
    .replace(/\s+/gu, " ")
    .replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu, "")
    .trim();
}

export function damagedText(s: string) {
  if (
    /[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\p{Co}\p{Cs}]|\(cid:\s*\d+\)|\\u[0-9a-f]{4}|锟斤拷|烫烫烫|(?:Ã.|Â.|â€|ä¸|æ–|å­){2,}/iu.test(
      s,
    )
  )
    return true;
  if (
    /(?:\b[A-Za-z]\s+){4,}[A-Za-z]\b|(?:[A-Za-z][^a-zA-Z0-9\s\u3400-\u9fff]){6,}|[!?？!#%@$*]{4,}/u.test(
      s,
    )
  )
    return true;
  return (s.match(/[A-Za-z]{4,}/g) ?? []).some(
    (word) =>
      word.length > 30 ||
      (word.length >= 12 && (word.match(/[aeiouy]/gi)?.length ?? 0) < 2) ||
      /[bcdfghjklmnpqrstvwxz]{7}/i.test(word) ||
      /([a-z])\1{3}/i.test(word) ||
      /(?:[a-z][A-Z]){4}/.test(word),
  );
}

// Scope these exclusions to whole PDFs. A selection, note, or annotation
// supplied explicitly by the reader must never pull in surrounding material.
export function bodyPages(texts: string[], paper: boolean) {
  if (!paper) return texts;
  const margins = new Map<string, number>();
  const rows = texts.map((s) => s.replace(/\r\n?/g, "\n").trim().split("\n"));
  for (const lines of rows) {
    if (lines.length < 2) continue;
    for (const edge of new Set([lines[0], lines[lines.length - 1]])) {
      const key = cleanLayout(edge);
      if (key && key.length < 70 && !/[。！？.!?]$/.test(key))
        margins.set(key, (margins.get(key) ?? 0) + 1);
    }
  }
  const chinese = mainlyChinese(texts.join("\n"));
  let inReferences = false;
  return rows.map((lines) => {
    if (inReferences) return "";
    const body = lines
      .filter((line, i) => {
        if (i > 0 && i < lines.length - 1) return true;
        const key = cleanLayout(line);
        return !pageNumber.test(key) && (margins.get(key) ?? 0) < 2;
      })
      .join("\n");
    // Some journals append an abstracts index covering other papers.
    if (
      /(?:^|\n)\s*(?:abstracts|英文摘要汇编|中英文摘要汇编)\s*(?:\n|$)/iu.test(
        body.slice(0, 480),
      ) ||
      (chinese &&
        /\babstracts?\b/i.test(body.slice(0, 360)) &&
        !mainlyChinese(body))
    )
      return "";
    const refs = bibliography.exec(body);
    if (refs) inReferences = true;
    return refs ? body.slice(0, refs.index) : body;
  });
}

export function readablePassage(quote: string, chinese: boolean) {
  if (
    damagedText(quote) ||
    /https?:\/\/|www\.|@|doi\s*:|版权声明|收稿日期|关键词[：:]|作者简介|基金项目|参考文献|文献标识码|中图分类号|\b(?:keywords?|references|bibliography|abstracts|copyright|issn|isbn)\s*[:：]|^[\[【]\s*\d+|\[(?:J|M|C|D|EB\/OL)\]|(?:vol\.|pp\.)\s*\d+|^.{1,20}出版社.{0,15}年/iu.test(
      quote,
    ) ||
    /^[，。；、：,;:）】》]|[，、：,:(（]$/.test(quote)
  )
    return false;
  const han = hanCount(quote);
  if (
    chinese &&
    (han < 6 ||
      han * 3 < latinCount(quote) ||
      /(?:[A-Za-z]{2,}\s+){5}[A-Za-z]{2,}/u.test(quote))
  )
    return false;
  if (han < 6) {
    const words = quote.match(/\b[a-z]{2,}\b/gi) ?? [];
    if (
      words.length < 4 ||
      words.filter((w) => /[aeiouy]/i.test(w)).length < words.length * 0.7
    )
      return false;
    if (
      /\b(?:19|20)\d{2}\b/.test(quote) &&
      /(?:\bet al\.|,\s*[A-Z]\.|\d+\s*[-–]\s*\d+)/i.test(quote)
    )
      return false;
  }
  return (han + latinCount(quote)) * 2 >= quote.replace(/\s/g, "").length;
}

// Preserve real technical terms. For Chinese sources, reject language
// drift in either field, even when the rest of the text shares a keyword.
export function readableItem(question: string, answer: string, quote: string) {
  const chinese = mainlyChinese(quote);
  const vocabulary = new Set(quote.toLowerCase().match(/[a-z]{3,}/g) ?? []);
  for (const s of [question, answer]) {
    if (
      damagedText(s) ||
      /<[^>]+>|\x60{3}|^\s*(?:null|undefined|n\/a|未知|无法回答)\s*$/i.test(s)
    )
      return false;
    if (!chinese) continue;
    const tokens = s.toLowerCase().match(/[a-z]{3,}/g) ?? [];
    if (tokens.some((w) => !vocabulary.has(w))) return false;
    if (latinCount(s) > hanCount(s) * 3 + 12 && !quote.includes(s))
      return false;
  }
  return !chinese || hanCount(question) >= 3;
}

/** PDF.js and Poppler can disagree about a hyphen printed at the end of a line.
 * Only join visibly wrapped English word fragments; keep math operators and
 * ordinary in-line hyphens intact. This affects comparison, never stored quotes.
 */
function comparisonText(text: string): string {
  return text.normalize("NFKC")
    .replace(/[\u00ad\u200b\ufeff]/g, "")
    .replace(/\u2010/g, "-")
    .toLowerCase();
}

// Only explicit line wraps become optional. Keep the position of every
// required hyphen so a single quote can mix retained and joined line ends.
function wrapPositions(text: string) {
  const marked = text.replace(
    /\b([a-z]{2,})-[ \t]*(?:\r\n?|\n|\u2028|\u2029)[ \t]*(?=[a-z]{2,}\b)/g,
    "$1\u00ad",
  ).replace(/\s+/g, "");
  const positions = new Map<number, boolean>();
  const flat = marked.replace(/\u00ad|(?<=[a-z])-(?=[a-z])/g, (sign, index: number) => {
    positions.set(index - positions.size, sign === "-");
    return "";
  });
  return { flat, positions };
}

/** Require one contiguous passage on the specified page, with layout-only normalization. */
export function matchesPdfQuote(pageText: string, quote: string): boolean {
  const selected = comparisonText(quote);
  const literal = selected.replace(/\s+/g, "");
  if (!literal) return false;
  const page = comparisonText(pageText);
  if (page.replace(/\s+/g, "").includes(literal)) return true;
  const wrapped = /-[ \t]*[\r\n\u2028\u2029]/;
  if (!wrapped.test(page) && !wrapped.test(selected)) return false;
  const passage = wrapPositions(selected);
  const source = wrapPositions(page);
  if (!passage.flat) return false;
  const required = [...source.positions].filter(([, hard]) => hard);
  let first = 0;
  for (let start = source.flat.indexOf(passage.flat); start !== -1;
    start = source.flat.indexOf(passage.flat, start + 1)) {
    const end = start + passage.flat.length;
    while (first < required.length && required[first][0] <= start) first++;
    let ok = true;
    for (let i = first; i < required.length && required[i][0] < end; i++)
      if (!passage.positions.has(required[i][0] - start)) {
        ok = false;
        break;
      }
    if (!ok) continue;
    for (const [offset, hard] of passage.positions)
      if (hard && !source.positions.has(start + offset)) {
        ok = false;
        break;
      }
    if (ok) return true;
  }
  return false;
}

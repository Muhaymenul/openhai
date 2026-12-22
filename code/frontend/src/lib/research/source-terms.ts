// A lexical mismatch is grounds to reject a question. A match alone does
// not establish entailment. Keep the exact source available for human review.
export function sharesTerm(text: string, quote: string) {
  const words = (s: string) =>
    s
      .normalize("NFKC")
      .toLowerCase()
      .match(/[a-z0-9]{3,}|[\p{Script=Han}]{2,}|[\p{L}]{3,}/gu) ?? [];
  const tokens = new Set(words(quote));
  for (const word of words(text)) {
    if (!/\p{Script=Han}/u.test(word)) {
      if (
        tokens.has(word) &&
        !/^(the|and|for|with|from|this|that|are|was|were|how|what|which|why)$/.test(
          word,
        )
      )
        return true;
      continue;
    }
    for (let i = 0; i < word.length - 1; i++) {
      const term = word.slice(i, i + 2);
      if (
        !/^(文章|作者|论文|本文|文中|研究|如何|什么|为何|哪些|认为|指出|以及|进行|可以|通过|中的|对于|一个|这一|这种|问题|提出|分析|主要|说明|上述|材料)$/.test(
          term,
        ) &&
        quote.includes(term)
      )
        return true;
    }
  }
  return false;
}

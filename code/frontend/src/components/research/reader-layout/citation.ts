// A CSS highlight leaves PDF.js nodes, browser selections and saved annotations intact.
function uniqueQuoteRange(layer: HTMLElement, quote: string) {
  const literal = quote.replace(/\s+/gu, "");
  if (literal.length < 6) return;
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let page = "";
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    nodes.push(node);
    page += node.data.replace(/\s+/gu, "");
  }
  const at = page.indexOf(literal);
  if (at < 0 || page.lastIndexOf(literal) !== at) return;
  const range = document.createRange();
  let offset = 0;
  for (const node of nodes) {
    for (let i = 0; i < node.length; i++) {
      if (/\s/u.test(node.data[i])) continue;
      if (offset === at) range.setStart(node, i);
      if (++offset === at + literal.length) {
        range.setEnd(node, i + 1);
        return range;
      }
    }
  }
}

export function showCitation(page: HTMLElement, quote: string) {
  // A page may enter view before PDF.js finishes rendering its text layer.
  // Wait briefly for its completion marker, then fall back to the page excerpt.
  let attempts = 0;
  let timeout: number | undefined;
  let mark: Highlight | undefined;
  function locate() {
    if (!page.isConnected || ++attempts > 12) return;
    const layer = page.querySelector<HTMLElement>(".textLayer");
    if (!layer?.querySelector(".endOfContent")) {
      timeout = window.setTimeout(locate, 150);
      return;
    }
    const range = uniqueQuoteRange(layer, quote);
    if (!range || !range.getClientRects().length) return;
    range.startContainer.parentElement?.scrollIntoView({
      block: "center",
      inline: "nearest",
      behavior: "smooth",
    });
    if (typeof Highlight !== "undefined" && CSS.highlights) {
      mark = new Highlight(range);
      CSS.highlights.set("openhai-citation", mark);
      timeout = window.setTimeout(clear, 5000);
    }
  }
  function clear() {
    window.clearTimeout(timeout);
    if (mark && CSS.highlights.get("openhai-citation") === mark)
      CSS.highlights.delete("openhai-citation");
  }
  locate();
  return clear;
}

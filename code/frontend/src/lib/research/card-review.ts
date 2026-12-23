import { sharesTerm } from "./source-terms";
import { z } from "zod";
import type { CardReview, CardReviewItem } from "./types";

interface CardSection {
  heading: string;
  summary: string;
  quote: string;
  page: number;
}

const pointers = z.array(z.object({
  text: z.string().trim().min(1).max(1200),
  page: z.number().int().positive().optional(),
  quote: z.string().trim().min(12).max(320).optional(),
}).strict()).max(32);
export interface ReviewHints {
  evidence?: z.infer<typeof pointers>;
  question?: string;
}

// Do not rely on array position, model-provided page numbers or verdicts
// embedded in the draft. Only the review turn can supply decisions.
const response = z
  .object({
    status: z.literal("completed"),
    items: z
      .array(
        z
          .object({
            index: z.number().int().min(1).max(6),
            evidence: pointers.optional(),
            question: z.string().trim().min(6).max(200).optional(),
            corrected_page: z.number().int().positive().optional(),
            verdict: z.enum([
              "supported",
              "partial",
              "contradicted",
              "insufficient",
            ]),
            reason: z.string().trim().min(1).max(140),
          })
          .strict(),
      )
      .min(1)
      .max(6),
  })
  .strict();

function numericFacts(text: string) {
  return (
    text
      .normalize("NFKC")
      .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
      .replace(/\s+%/g, "%")
      .match(/\d+(?:\.\d+)?%?/g) ?? []
  );
}

// Conservative veto only. A new number or obvious reversal warrants a
// human check, even if the second model call endorsed the draft.
export function flagMismatch(
  section: CardSection,
): Pick<CardReviewItem, "verdict" | "reason"> | undefined {
  const evidence = new Set(numericFacts(section.quote));
  const text = section.quote.normalize("NFKC").replace(/\s+/gu, "");
  const claimText = section.summary.normalize("NFKC").replace(/\s+/gu, "");
  const acronyms =
    (section.heading + " " + section.summary).match(/(?<![A-Za-z])[A-Z]{3,}(?![A-Za-z])/g) ?? [];
  const chinese = (s: string) =>
    (s.match(/\p{Script=Han}/gu)?.length ?? 0) >= 8;
  // Check for topic drift even if the reviewer blindly approves a claim.
  // Don't require shared Chinese words for a translation of a foreign-language quote.
  if (
    (chinese(text) && chinese(claimText) && !sharesTerm(claimText, text)) ||
    acronyms.some((a) => !text.toUpperCase().includes(a))
  ) {
    return {
      verdict: "insufficient",
      reason: "概括中的核心用语或缩写与该段原文不符，请回看原句。",
    };
  }
  if (numericFacts(section.summary).some((value) => !evidence.has(value)))
    return {
      verdict: "partial",
      reason: "观点含有引文未列出的数字或比例，请核对原文中的数值和单位。",
    };
  const quote = section.quote.replace(/\s/g, "");
  const claim = section.summary.replace(/\s/g, "");
  for (const term of [
    "显著提高",
    "显著提升",
    "显著增加",
    "显著降低",
    "显著减少",
    "显著改善",
    "存在显著差异",
  ]) {
    const negated = new RegExp("(?:未能|没有|并未|未|不能|并不|不)" + term);
    if (
      quote.includes(term) &&
      claim.includes(term) &&
      negated.test(quote) !== negated.test(claim)
    )
      return {
        verdict: "insufficient",
        reason: "观点和引文对研究效果的肯定或否定表述不同，请核对原句。",
      };
  }
}

export function readCardReview(
  raw: unknown,
  sections: CardSection[],
  hints?: Map<number, ReviewHints>,
): CardReview {
  const unavailable: CardReview = { status: "unavailable", items: [] };
  const parsed = response.safeParse(raw);
  if (!parsed.success || parsed.data.items.length !== sections.length)
    return unavailable;
  const byIndex = new Map(parsed.data.items.map((item) => [item.index, item]));
  const items: CardReviewItem[] = [];
  for (const [offset, section] of sections.entries()) {
    const decision = byIndex.get(offset + 1);
    if (!decision) return unavailable;
    items.push({
      index: decision.index,
      verdict: decision.verdict,
      reason: decision.reason,
      ...(decision.corrected_page !== undefined
        ? { originalPage: section.page }
        : {}),
      ...(decision.verdict === "supported" ? flagMismatch(section) : undefined),
      heading: section.heading,
      claim: section.summary,
      page: decision.corrected_page ?? section.page,
    });
  }
  for (const { index, evidence, question } of parsed.data.items)
    hints?.set(index, { evidence, question });
  return { status: "completed", items };
}

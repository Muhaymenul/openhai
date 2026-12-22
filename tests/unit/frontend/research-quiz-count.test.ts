import { describe, expect, it } from "vitest";
import { learningSchema } from "@/lib/research/learning-schema";
import {
  DEFAULT_QUIZ_COUNT,
  initialQuizCount,
  MAX_QUIZ_COUNT,
  parseQuizCount,
} from "@/lib/research/learning-types";
import { reviewCreateSchema } from "@/lib/research/review/schemas";
import { studyPrompt } from "@/components/research/study/frameworks";
import { createStudyGenerationAction } from "@/components/research/study/generation-action";

describe("custom quiz size", () => {
  const base = { task: "quiz", source: { kind: "paper" } };

  it("accepts one through five questions and keeps longer review decks", () => {
    expect(DEFAULT_QUIZ_COUNT).toBe(5);
    expect(MAX_QUIZ_COUNT).toBe(5);
    expect(initialQuizCount()).toBe(5);
    expect(initialQuizCount(8)).toBe(5);
    expect(initialQuizCount(2)).toBe(2);
    expect(learningSchema.safeParse(base).success).toBe(true);
    for (let count = 1; count <= MAX_QUIZ_COUNT; count++) {
      expect(parseQuizCount(String(count))).toBe(count);
      expect(learningSchema.parse({ ...base, count }).count).toBe(count);
    }
    const deck = {
      actionId: "save-quiz",
      paperId: "current-paper",
      questions: Array.from({ length: 50 }, (_, i) => ({
        question: "问题" + i,
        answer: "答案" + i,
      })),
    };
    expect(reviewCreateSchema.safeParse(deck).success).toBe(true);
    deck.questions.push({ question: "多余", answer: "超限" });
    expect(reviewCreateSchema.safeParse(deck).success).toBe(false);
  });

  it("blocks incomplete edits, invalid values and out-of-range requests", () => {
    for (const text of ["", "0", "-1", "6", "8", "2.5", "1e1", "三", " "])
      expect(parseQuizCount(text)).toBeUndefined();
    for (const count of [-1, 0, 6, 8, 2.5, "7", null, NaN, Infinity])
      expect(learningSchema.safeParse({ ...base, count }).success).toBe(false);
  });

  it("uses the custom count in the study shortcut only for recall", () => {
    const submitted: string[] = [];
    const generate = createStudyGenerationAction();
    generate("recall", false, (prompt) => submitted.push(prompt), 4);
    expect(submitted[0]).toContain("生成 4 道自测题");
    expect(studyPrompt("recall")).toContain("生成 5 道自测题");
    expect(studyPrompt("cornell", 4)).toBe(studyPrompt("cornell"));
  });
});

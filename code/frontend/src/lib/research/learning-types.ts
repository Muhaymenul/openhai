import type { SourceRef } from "./types";

export const DEFAULT_QUIZ_COUNT = 5;
export const MAX_QUIZ_COUNT = 5;

// Only use this to initialize a new request from an older saved quiz.
// The saved run and any existing review deck keep their original size.
export function initialQuizCount(previous?: number) {
  return parseQuizCount(String(previous)) ?? DEFAULT_QUIZ_COUNT;
}

// Keep incomplete edits as strings rather than silently substituting a preset.
export function parseQuizCount(value: string): number | undefined {
  if (!/^[0-9]+$/.test(value)) return undefined;
  const count = Number(value);
  return count >= 1 && count <= MAX_QUIZ_COUNT ? count : undefined;
}

export type LearningSource =
  | { kind: "paper" }
  | { kind: "selection" }
  | { kind: "annotations"; ids: string[]; versions?: Record<string, number> }
  | { kind: "note"; noteId: string; version: number };

export interface LearningRequest {
  task: "notes" | "quiz" | "explain" | "understanding";
  source: LearningSource;
  detail?: "brief" | "example" | "deep";
  reflection?: string;
  count?: number;
}

export interface LearningMaterial {
  label: string;
  body: string;
  sources: SourceRef[];
}

export function learningTitle(request: LearningRequest): string {
  return {
    notes: "整理阅读笔记",
    quiz: "生成自测题",
    explain: "解释选文",
    understanding: "检查我的理解",
  }[request.task];
}

export function learningScopeLabel(source: LearningSource): string {
  return {
    paper: "当前论文",
    selection: "当前选文",
    annotations: "所选批注",
    note: "当前笔记",
  }[source.kind];
}

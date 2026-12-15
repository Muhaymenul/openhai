import type { SourceRef } from "../types";

export interface Evidence extends SourceRef {
  paperId: string;
  title: string;
  page: number;
  quote: string;
  contentRevision: string;
}
export interface Hit {
  source: Evidence;
  terms: string[];
  score: number;
}
export interface Study {
  id: string;
  title: string;
  year: number | null;
  authors: string;
  hits: Hit[];
}
export type Lens = "thread" | "theory" | "debate";
export interface Clue {
  kind: Lens;
  label: string;
  reason: string;
  evidence: [Evidence, Evidence];
}
export interface Synthesis {
  question: string;
  terms: string[];
  total: number;
  scanned: number;
  indexed: boolean;
  matched: number;
  truncated: number;
  noText: number;
  studies: Study[];
  clues: Clue[];
  demonstration: boolean;
}

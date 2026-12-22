"use client";

import { useId } from "react";
import { MAX_QUIZ_COUNT, parseQuizCount } from "@/lib/research/learning-types";
import styles from "../styles";
import local from "./learning.module.css";

export function QuizCountField({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange(value: string): void;
}) {
  const hint = useId();
  const invalid = parseQuizCount(value) === undefined;
  return (
    <label className={styles.formLabel}>
      题目数量（1 至 {MAX_QUIZ_COUNT} 题）
      <input
        aria-label="自测题目数量"
        aria-describedby={hint}
        aria-invalid={invalid}
        type="number"
        inputMode="numeric"
        min={1}
        max={MAX_QUIZ_COUNT}
        step={1}
        required
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onFocus={(event) => event.currentTarget.select()}
      />
      <small id={hint} className={local.countHint} aria-live="polite">
        {invalid ? (
          <>请输入 1 至 {MAX_QUIZ_COUNT} 之间的整数。</>
        ) : (
          "材料不足时，实际生成的题目可能少于设定数量。"
        )}
      </small>
    </label>
  );
}

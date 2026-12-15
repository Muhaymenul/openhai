import { Check, Download, NotebookPen } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { makeReview } from "@/lib/research/synthesis/draft";
import type { Synthesis } from "@/lib/research/synthesis/types";
import type { SourceRef } from "@/lib/research/types";
import { errorText, postJson } from "../api";
import { StudyMarkdown } from "../study/StudyMarkdown";
import styles from "./synthesis.module.css";

interface Props {
  result: Synthesis;
  included: string[];
  setIncluded(ids: string[]): void;
  onRefresh(): Promise<void>;
  notify(message: string, error?: boolean): void;
  onOpen(source: SourceRef): void;
  busy: boolean;
  setBusy(busy: boolean): void;
}

export function ReviewPreview({
  result,
  included,
  setIncluded,
  onRefresh,
  notify,
  onOpen,
  busy,
  setBusy,
}: Props) {
  const [stored, setStored] = useState<string[]>([]);
  const actions = useRef(new Map<string, string>());
  const selected = result.studies.filter((p) => included.includes(p.id));
  const key = JSON.stringify(selected.map((p) => p.id));
  const review = useMemo(
    () =>
      makeReview(
        result.question,
        result.studies.filter((p) => included.includes(p.id)),
        result.demonstration,
      ),
    [result, included],
  );
  const saved = stored.includes(key);

  async function save() {
    if (!review || saved || busy) return;
    setBusy(true);
    try {
      if (!actions.current.has(key)) {
        const token = crypto.getRandomValues(new Uint32Array(4)).join("-");
        actions.current.set(key, "synthesis-" + token);
      }
      await postJson("/notes", {
        ...review,
        actionId: actions.current.get(key),
        paperId: review.sources[0].paperId,
        kind: "analysis",
        status: "draft",
      });
      setStored((items) => [...items, key]);
      notify("已保存到研究笔记，可继续编辑并核对引用。");
      await onRefresh();
    } catch (cause) {
      notify(errorText(cause), true);
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!review) return;
    const blob = new Blob([review.body], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.download = "教研阅记-文献综述草稿.md";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className={styles.draft}>
      <details className={styles.scope}>
        <summary>调整综述来源 · 已选 {selected.length} 篇</summary>
        <div className={styles.options}>
          {result.studies.map((study) => (
            <label key={study.id}>
              <input
                type="checkbox"
                disabled={busy}
                checked={included.includes(study.id)}
                onChange={(e) =>
                  setIncluded(
                    e.target.checked
                      ? [...included, study.id]
                      : included.filter((id) => id !== study.id),
                  )
                }
              />
              {study.title}
            </label>
          ))}
        </div>
      </details>
      {!review ? (
        <p>请至少选一篇有原文的文献。</p>
      ) : (
        <>
          <div className={styles.actions}>
            <button
              className={styles.primary}
              disabled={saved || busy}
              onClick={() => void save()}
            >
              {saved ? <Check size={16} /> : <NotebookPen size={16} />}{" "}
              {saved ? "已保存到研究笔记" : "保存到研究笔记"}
            </button>
            <button className={styles.action} onClick={download}>
              <Download size={15} /> 下载 Markdown
            </button>
          </div>
          <p className={styles.notice}>
            本稿基于原文摘录自动整理，引用按文献编号。可点击页码回读，在研究笔记中继续编辑。
          </p>
          <article className={styles.preview}>
            <StudyMarkdown content={review.body} highlightCode={false} />
          </article>
          <details>
            <summary>逐条核对引用（{review.sources.length}）</summary>
            {review.sources.map((source, i) => (
              <button
                key={i}
                className={styles.source}
                onClick={() => onOpen(source)}
              >
                <strong>
                  {source.title} · 第 {source.page} 页
                </strong>
                <span>{source.quote}</span>
              </button>
            ))}
          </details>
        </>
      )}
    </section>
  );
}

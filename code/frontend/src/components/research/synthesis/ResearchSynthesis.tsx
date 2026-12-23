"use client";

import { ArrowUpRight, BookOpenText, Network, Search } from "lucide-react";
import { useState } from "react";
import { replaceSensitive } from "@/lib/research/question-policy";
import type {
  ResearchGraph,
  ResearchPaper,
  SourceRef,
} from "@/lib/research/types";
import type {
  Clue,
  Evidence,
  Lens,
  Study,
  Synthesis,
} from "@/lib/research/synthesis/types";
import { chronological } from "@/lib/research/synthesis/clues";
import { postJson, errorText } from "../api";
import { ReviewPreview } from "./ReviewPreview";
import styles from "./synthesis.module.css";

interface Props {
  papers: ResearchPaper[];
  onOpen(source: SourceRef): void;
  onRefresh(): Promise<void>;
  notify(message: string, error?: boolean): void;
}
type View = "hits" | Lens | "draft";
const labels: Record<View, string> = {
  hits: "原文证据",
  thread: "研究脉络",
  theory: "理论演变",
  debate: "研究争议",
  draft: "综述草稿",
};
const empty: Record<Lens, string> = {
  thread: "尚未找到提及同一主题的两篇文献。可扩大范围，或改用更短的关键词。",
  theory: "暂未找到可对照的理论或模型。可试试“认知负荷”“建构主义”等概念。",
  debate:
    "暂未发现同一议题和指标下的差异表述。可以用“学习动机”“学业成绩”等指标再检索。",
};
const pairId = (clue: Clue) =>
  JSON.stringify([clue.kind, ...clue.evidence.map((s) => s.paperId)]);
const toggle = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id];

function Source({
  source,
  onOpen,
  showTitle = false,
}: {
  source: Evidence;
  onOpen: Props["onOpen"];
  showTitle?: boolean;
}) {
  return (
    <button
      type="button"
      className={styles.source}
      onClick={() => onOpen(source)}
      title={`打开《${source.title}》第 ${source.page} 页`}
    >
      {showTitle && <strong>{source.title}</strong>}
      <span>{source.quote}</span>
      <small>
        查看第 {source.page} 页 <ArrowUpRight size={14} />
      </small>
    </button>
  );
}

function Findings({
  study,
  onOpen,
  included,
  onToggle,
}: {
  study: Study;
  onOpen: Props["onOpen"];
  included: boolean;
  onToggle(): void;
}) {
  return (
    <article className={styles.row}>
      <div className={styles.headline}>
        <div>
          <h2>{study.title}</h2>
          <p>
            {[
              study.year ?? "年份待补",
              study.authors,
              study.hits[0].terms.join("、"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <label>
          <input type="checkbox" checked={included} onChange={onToggle} />{" "}
          纳入综述
        </label>
      </div>
      <Source source={study.hits[0].source} onOpen={onOpen} />
      {study.hits.length > 1 && (
        <details>
          <summary>更多摘录（{study.hits.length - 1}）</summary>
          {study.hits.slice(1).map(({ source }, index) => (
            <Source key={index} source={source} onOpen={onOpen} />
          ))}
        </details>
      )}
    </article>
  );
}

export function ResearchSynthesis({
  papers,
  onOpen,
  onRefresh,
  notify,
}: Props) {
  const [query, setQuery] = useState("");
  const privateQuery = !!replaceSensitive(query);
  const [scope, setScope] = useState<string[]>([]);
  const [result, setResult] = useState<Synthesis | null>(null);
  const [view, setView] = useState<View>("hits");
  const [scopeOpen, setScopeOpen] = useState(false);
  const [draftOpened, setDraftOpened] = useState(false);
  const [included, setIncluded] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const available = papers.filter((p) => !p.trashedAt);
  const ids = scope.filter((id) => available.some((p) => p.id === id));
  const stale = result?.studies.some(
    (study) =>
      !available.some(
        (paper) =>
          paper.id === study.id &&
          paper.contentRevision === study.hits[0].source.contentRevision &&
          paper.title.slice(0, 500) === study.title &&
          paper.authors.slice(0, 300) === study.authors &&
          (/^(?:1[0-9]{3}|20[0-9]{2})$/.test(paper.year)
            ? Number(paper.year)
            : null) === study.year,
      ),
  );

  async function search(value: string) {
    if (busy || !value.trim() || !available.length || replaceSensitive(value))
      return;
    if (ids.length !== scope.length) {
      setScope(ids);
      setError("部分文献已移出文献库。请确认检索范围后再试。");
      return;
    }
    setError("");
    setBusy(true);
    setResult(null);
    setDraftOpened(false);
    setQuery(value);
    try {
      const data = await postJson<Synthesis>("/synthesis", {
        query: value.trim(),
        paperIds: ids.length ? ids : undefined,
      });
      setIncluded(data.studies.map((p) => p.id));
      setConfirmed([]);
      setResult(data);
      setView("hits");
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(clue: Clue) {
    if (busy || stale) return;
    setBusy(true);
    const [source, target] = clue.evidence.map(
      (item) => "paper-" + item.paperId,
    );
    const kind = "synthesis_" + clue.kind;
    try {
      const graph = await postJson<ResearchGraph>("/graph", {
        action: "add",
        source,
        target,
        kind,
        label: clue.label,
        rationale: clue.reason,
        evidence: clue.evidence,
      });
      const found = graph.edges.some(
        (edge) =>
          edge.source === source &&
          edge.target === target &&
          edge.kind === kind &&
          edge.status === "confirmed" &&
          !edge.stale &&
          clue.evidence.every((item) =>
            edge.evidence.some(
              (e) =>
                e.paperId === item.paperId &&
                e.page === item.page &&
                e.quote === item.quote,
            ),
          ),
      );
      if (!found) {
        notify("图谱已有该类型的关系，请到图谱核对已有证据。", true);
        return;
      }
      setConfirmed((values) => [...values, pairId(clue)]);
      notify("已确认关系，可在知识图谱中核对两处来源。");
      await onRefresh();
    } catch (cause) {
      notify(errorText(cause), true);
    } finally {
      setBusy(false);
    }
  }

  const clues = result?.clues.filter((item) => item.kind === view) ?? [];
  return (
    <section className={styles.page} aria-label="跨文献研究">
      <header>
        <h1>跨文献研究</h1>
        <p>从个人文献库查找原文，沿时间线比较研究，整理带页码的综述。</p>
      </header>
      <form
        className={styles.search}
        onSubmit={(e) => {
          e.preventDefault();
          void search(query);
        }}
      >
        <input
          type="search"
          aria-label="检索主题或研究问题"
          aria-invalid={privateQuery}
          aria-describedby={privateQuery ? "private-query-note" : undefined}
          placeholder="例如，课堂反馈如何影响学习动机？"
          maxLength={160}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          disabled={!available.length || busy}
        />
        <button
          type="submit"
          className={styles.primary}
          disabled={!available.length || !query.trim() || busy || privateQuery}
        >
          <Search size={17} /> 检索
        </button>
      </form>
      {privateQuery && (
        <p role="alert" id="private-query-note">
          未发送。检索词可能含个人信息或密钥，请移除后再检索。
        </p>
      )}
      {!available.length ? (
        <p role="status">文献库还没有论文。请先上传带有可提取文字的 PDF。</p>
      ) : (
        <>
          <details
            className={styles.scope}
            onToggle={(e) => setScopeOpen(e.currentTarget.open)}
          >
            <summary>
              检索范围 ·{" "}
              {ids.length
                ? `已选 ${ids.length} 篇`
                : `全部 ${available.length} 篇`}
              {available.length > 40 && !ids.length
                ? "（优先检索主题相关的 40 篇）"
                : ""}
            </summary>
            <button disabled={busy} onClick={() => setScope([])}>
              恢复全部
            </button>
            <div className={styles.options}>
              {scopeOpen &&
                available.map((paper) => (
                  <label key={paper.id}>
                    <input
                      type="checkbox"
                      checked={ids.includes(paper.id)}
                      disabled={
                        busy || (ids.length >= 40 && !ids.includes(paper.id))
                      }
                      onChange={() => setScope(toggle(ids, paper.id))}
                    />
                    {paper.title}
                  </label>
                ))}
            </div>
          </details>
          {!result && !busy && (
            <div className={styles.examples}>
              立即检索示例
              {["课堂反馈", "形成性评价", "自我调节学习"].map((value) => (
                <button key={value} type="button" aria-label={`立即检索示例“${value}”`} onClick={() => void search(value)}>
                  {value}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {busy && !result && <p role="status">正在检索文献库中的逐页文本…</p>}
      {stale && (
        <p role="alert">检索后的文献或信息有更新，请重新检索再使用证据。</p>
      )}
      {result && !stale && (
        <>
          <div className={styles.summary} role="status">
            <strong>“{result.question}”</strong> ·{" "}
            {result.indexed
              ? "全文索引预选，"
              : result.scanned < result.total
                ? "题名、主题和标签预选，"
                : ""}
            精读 {result.scanned} / {result.total} 篇，命中 {result.matched} 篇
            {result.matched > result.studies.length &&
              `，展示前 ${result.studies.length} 篇`}
            。{result.noText > 0 && `${result.noText} 篇没有可读文字。`}
            {result.truncated > 0 &&
              `${result.truncated} 篇有截断，每篇最多查 400 页或 12 万字。`}
            {result.demonstration && "含演示材料，仅用于功能试读。"}
            <p>
              按命中概念和原文短语排序，部分教育术语支持中英互查 ·{" "}
              {result.terms.join("、")}
            </p>
          </div>
          {!result.studies.length ? (
            <p>
              没有找到可引用的原文。可换用文中的关键词，或检查 PDF
              是否为扫描件。
            </p>
          ) : (
            <>
              <nav className={styles.tabs} aria-label="研究结果">
                {(Object.keys(labels) as View[]).map((key) => (
                  <button
                    key={key}
                    aria-pressed={view === key}
                    onClick={() => {
                      if (key === "draft") setDraftOpened(true);
                      setView(key);
                    }}
                  >
                    {labels[key]}{" "}
                    <small>
                      {key === "hits"
                        ? result.studies.length
                        : key === "draft"
                          ? included.length
                          : result.clues.filter((clue) => clue.kind === key)
                              .length}
                    </small>
                  </button>
                ))}
              </nav>
              {view === "hits" &&
                result.studies.map((study) => (
                  <Findings
                    key={study.id}
                    study={study}
                    onOpen={onOpen}
                    included={included.includes(study.id)}
                    onToggle={() => setIncluded(toggle(included, study.id))}
                  />
                ))}
              {view === "thread" && (
                <ol className={styles.timeline}>
                  {chronological(result.studies).map((study) => (
                    <li key={study.id}>
                      <strong>{study.year ?? "年份待补"}</strong>
                      <button onClick={() => onOpen(study.hits[0].source)}>
                        {study.title} <BookOpenText size={15} />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {view !== "hits" && view !== "draft" && (
                <>
                  <p className={styles.notice}>
                    {clues.length
                      ? "候选关系由关键词、年份和原文表述自动匹配。请阅读两处证据后再确认，确认后才写入图谱。"
                      : empty[view]}
                  </p>
                  {clues.map((clue) => (
                    <article key={pairId(clue)} className={styles.row}>
                      <div className={styles.headline}>
                        <h2>{clue.label} · 候选</h2>
                        <button
                          className={styles.action}
                          disabled={busy || confirmed.includes(pairId(clue))}
                          onClick={() => void confirm(clue)}
                        >
                          <Network size={15} />{" "}
                          {confirmed.includes(pairId(clue))
                            ? "已加入图谱"
                            : "确认并加入图谱"}
                        </button>
                      </div>
                      <p>{clue.reason}</p>
                      <div className={styles.pair}>
                        {clue.evidence.map((source) => (
                          <Source
                            key={source.paperId}
                            source={source}
                            onOpen={onOpen}
                            showTitle
                          />
                        ))}
                      </div>
                    </article>
                  ))}
                </>
              )}
              {draftOpened && (
                <div hidden={view !== "draft"}>
                  <ReviewPreview
                    result={result}
                    included={included}
                    setIncluded={setIncluded}
                    onRefresh={onRefresh}
                    notify={notify}
                    onOpen={onOpen}
                    busy={busy}
                    setBusy={setBusy}
                  />
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

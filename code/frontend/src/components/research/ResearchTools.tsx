"use client";

import { DEFAULT_RESEARCH_TOPIC } from "@/lib/research/settings";
import { READER_LAYOUT_KEY } from "./reader-layout/layout-preferences";
import { READER_TEXT_SIZE_KEY } from "./study/ReaderTextSize";
import { StudyMarkdown } from "./study/StudyMarkdown";
import { ArchivedReport } from "./qa/CardReviewPanel";
import { currentReport, isPaperReport } from "./qa/paper-report";
import { readerError } from "./qa/reader-actions";
import { AccountMenu, useAccountUser } from "./account/AccountGate";
import { studyLabel } from "./study/frameworks";
import type {
  ResearchPaper,
  ResearchRun,
  ResearchSettings,
  SearchResult,
  SourceRef,
} from "@/lib/research/types";
import {
  Activity,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  Check,
  ChevronRight,
  Clock3,
  FolderOpen,
  GraduationCap,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  displayDate,
  errorText,
  isRunActive,
  patchJson,
  researchApi,
  runLabels,
} from "./api";
import { EmptyState, Loading, Modal } from "./ResearchUi";
import styles from "./styles";
import { ResearchPlanner } from "./planner/ResearchPlanner";

interface Health {
  ok?: boolean;
  available?: boolean;
  configured?: boolean;
  model?: string;
  provider?: string;
  active_runs?: number;
}
export function SearchView({
  query,
  onQuery,
  onOpenSource,
}: {
  query: string;
  onQuery(value: string): void;
  onOpenSource(source: SourceRef): void;
}) {
  const [scope, setScope] = useState("personal");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!query.trim()) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      void researchApi<{ results: SearchResult[] }>(
        "/search?q=" + encodeURIComponent(query) + "&scope=" + scope,
        { signal: controller.signal },
      )
        .then((result) => setResults(result.results))
        .catch((failure: unknown) => {
          if (!controller.signal.aborted) setError(errorText(failure));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, scope]);
  const labels: Record<SearchResult["type"], string> = {
    paper: "论文",
    page: "原文片段",
    note: "研究笔记",
    annotation: "阅读批注",
    knowledge: "教育概念",
  };
  return (
    <div className={styles.searchPage}>
      <div className={styles.pageHeading}>
        <div>
          <h1>个人研究检索</h1>
        </div>
      </div>
      <div className={styles.searchHero}>
        <Search size={23} />
        <input
          autoFocus
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="例如：形成性评价、混合研究、教师反馈…"
          aria-label="输入检索关键词"
        />
        <kbd>个人资料</kbd>
      </div>
      <div className={styles.scopeTabs}>
        {[
          ["personal", "个人研究知识库"],
          ["education", "教育概念库"],
          ["all", "所有资料"],
        ].map(([value, label]) => (
          <button
            key={value}
            className={scope === value ? styles.scopeActive : ""}
            onClick={() => setScope(value)}
          >
            {value === "education" ? (
              <GraduationCap size={15} />
            ) : (
              <BookMarked size={15} />
            )}
            {label}
          </button>
        ))}
      </div>
      {loading && <Loading label="正在检索资料…" />}
      {error && <div className={styles.inlineError}>{error}</div>}
      {!loading && query && (
        <div className={styles.resultCount}>
          找到 {results.length} 条相关资料 <span>所有结果保留原始来源</span>
        </div>
      )}
      <div className={styles.searchResults}>
        {(query.trim() ? results : []).map((result) => (
          <article key={result.id + "-" + (result.page ?? 0)}>
            <div className={styles.smallMeta}>
              <span
                className={
                  result.type === "knowledge"
                    ? styles.conceptCategory
                    : styles.paperTopic
                }
              >
                {labels[result.type]}
              </span>
              {result.page && <span>第 {result.page} 页</span>}
            </div>
            <button
              onClick={() =>
                onOpenSource(
                  result.source ?? {
                    paperId: result.paperId,
                    page: result.page,
                    quote: result.snippet,
                    title: result.title,
                  },
                )
              }
            >
              <h3>{result.title}</h3>
              <ArrowUpRight size={18} />
            </button>
            <p>{result.snippet}</p>
            <footer>
              <BookOpen size={12} />
              {result.source?.citation ||
                result.source?.title ||
                (result.type === "knowledge"
                  ? "教育学参考资料"
                  : "个人研究资料")}
            </footer>
          </article>
        ))}
      </div>
      {!query && (
        <div className={styles.searchSuggestions}>
          <div>
            {["形成性评价", "课堂教学", "研究方法", "学习动机"].map((value) => (
              <button key={value} onClick={() => onQuery(value)}>
                {value}
                <ArrowUpRight size={12} />
              </button>
            ))}
          </div>
        </div>
      )}
      {!loading && !!query && !results.length && !error && (
        <EmptyState
          title="暂未找到相关资料"
          description="换一个关键词试试，或者先上传论文、确认一条阅读笔记。"
        />
      )}
    </div>
  );
}

export function TasksSettings({
  initialTab = "tasks",
  returnPaper,
  returnPage,
  history,
  papers,
  onRefresh,
  onOpenSource,
  notify,
}: {
  initialTab?: "tasks" | "settings";
  returnPaper?: ResearchPaper;
  returnPage?: number;
  history: ResearchRun[];
  papers: ResearchPaper[];
  onRefresh(): Promise<void>;
  onOpenSource(source: SourceRef): void;
  notify(message: string, error?: boolean): void;
}) {
  function resumeReading() {
    if (returnPaper)
      onOpenSource({ paperId: returnPaper.id, page: returnPage });
  }
  const [tab, setTab] = useState<"tasks" | "settings" | "planner">(initialTab);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const user = useAccountUser();
  const [settings, setSettings] = useState<ResearchSettings | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [checking, setChecking] = useState(false);
  const [selected, setSelected] = useState<ResearchRun | null>(null);
  const [topic, setTopic] = useState("");
  useEffect(() => {
    let active = true;
    void researchApi<{ settings: ResearchSettings; health: Health }>(
      "/settings",
    )
      .then((result) => {
        if (!active) return;
        setSettings(result.settings);
        setHealth(result.health);
        setTopic(result.settings.defaultTopic);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadFailed(true);
        notify(errorText(error), true);
      });
    return () => {
      active = false;
    };
  }, [notify, loadAttempt]);
  async function check() {
    setChecking(true);
    try {
      const result = await researchApi<{ health: Health }>("/health");
      setHealth(result.health);
      notify(
        !result.health.ok
          ? "分析服务尚未就绪，请联系管理员。"
          : result.health.configured
            ? "分析服务正常，模型配置已载入。"
            : "分析服务正常，请在个人账户中配置模型。",
        !result.health.ok,
      );
      await onRefresh();
    } catch (error) {
      notify(errorText(error), true);
    } finally {
      setChecking(false);
    }
  }
  async function saveSettings(reset = false) {
    if (saving || !settings) return;
    setSaving(true);
    try {
      const result = await patchJson<{ settings: ResearchSettings }>(
        "/settings",
        {
          defaultTopic: reset ? DEFAULT_RESEARCH_TOPIC : topic.trim(),
          version: settings.version,
        },
      );
      setSettings(result.settings);
      setTopic(result.settings.defaultTopic);
      if (reset) {
        setConfirmReset(false);
        try {
          window.localStorage.removeItem(READER_LAYOUT_KEY);
          window.localStorage.removeItem(READER_TEXT_SIZE_KEY);
        } catch {
          notify(
            "默认研究主题已恢复。浏览器阻止更改本机阅读偏好，请在阅读器内调整。",
            true,
          );
          return;
        }
      }
      notify(reset ? "已恢复默认主题和本机阅读偏好。" : "工作区偏好已保存。");
    } catch (error) {
      notify(errorText(error), true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className={styles.standardPage}>
      {returnPaper && (
        <button
          type="button"
          title={returnPaper.title}
          className={styles.returnToPaper}
          onClick={resumeReading}
        >
          <BookOpen size={16} />
          返回阅读<span>{returnPaper.title}</span>
        </button>
      )}
      <div className={styles.pageHeading}>
        <div>
          <h1>任务与设置</h1>
        </div>
        <button
          className={styles.secondaryButton}
          onClick={() => void check()}
          disabled={checking}
        >
          <RefreshCw size={15} className={checking ? styles.spin : ""} />
          检查分析服务
        </button>
      </div>
      <div className={styles.scopeTabs}>
        <button
          className={tab === "tasks" ? styles.scopeActive : ""}
          aria-pressed={tab === "tasks"}
          onClick={() => setTab("tasks")}
        >
          <Activity size={16} />
          分析任务<span>{history.length}</span>
        </button>
        <button
          className={tab === "settings" ? styles.scopeActive : ""}
          aria-pressed={tab === "settings"}
          onClick={() => setTab("settings")}
        >
          <Settings size={16} />
          工作区设置
        </button>
        <button
          className={tab === "planner" ? styles.scopeActive : ""}
          aria-pressed={tab === "planner"}
          onClick={() => setTab("planner")}
        >
          <Clock3 size={16} />
          研究待办
        </button>
      </div>
      {tab === "planner" ? (
        <ResearchPlanner
          papers={papers}
          onOpenSource={onOpenSource}
          notify={notify}
        />
      ) : tab === "tasks" ? (
        <div className={styles.taskPanel}>
          <div className={styles.panelHeading}>
            <h3>任务记录</h3>
            <span className={styles.mutedSmall}>真实执行状态与结果</span>
          </div>
          {[...history]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map((run) => (
              <button
                className={styles.taskRow}
                key={run.id}
                onClick={() => setSelected(run)}
              >
                <span
                  className={
                    isRunActive(run)
                      ? styles.statIconIndigo
                      : run.status === "completed"
                        ? styles.statIconTeal
                        : styles.statIconAmber
                  }
                >
                  {isRunActive(run) ? (
                    <LoaderCircle size={17} className={styles.spin} />
                  ) : run.status === "completed" ? (
                    <Check size={17} />
                  ) : (
                    <Clock3 size={17} />
                  )}
                </span>
                <div>
                  <strong>
                    {studyLabel(run.question) ?? run.question.slice(0, 90)}
                  </strong>
                  <p>
                    {papers.find((paper) => paper.id === run.paperId)?.title ||
                      "研究论文"}
                  </p>
                </div>
                <span
                  className={
                    isRunActive(run) ? styles.runningTag : styles.mutedSmall
                  }
                >
                  {runLabels[run.status]}
                </span>
                <small>{displayDate(run.createdAt)}</small>
                <ChevronRight size={16} />
              </button>
            ))}
          {!history.length && (
            <EmptyState
              icon={<Activity size={24} />}
              title="暂无分析任务"
              description="从文献库打开一篇论文，向阅读助手提问后，就能在这里查看处理进度。"
            />
          )}
        </div>
      ) : (
        <div className={styles.settingsGrid}>
          <section className={styles.settingsCard}>
            <div className={styles.panelHeading}>
              <h3>
                <Sparkles size={17} />
                分析服务
              </h3>
              <span
                className={health?.ok ? styles.confirmedTag : styles.draftTag}
              >
                {health?.ok ? "服务就绪" : "待检查"}
              </span>
            </div>
            <div className={styles.settingsBody}>
              <dl>
                <div>
                  <dt>当前模型</dt>
                  <dd>
                    {user && !user.configured
                      ? user.legacy
                        ? "沿用部署配置"
                        : "未设置"
                      : user?.model ||
                        health?.model ||
                        settings?.model ||
                        "尚未载入"}
                  </dd>
                </div>
                <div>
                  <dt>模型配置</dt>
                  <dd>
                    {(user?.configured ?? health?.configured)
                      ? "已配置"
                      : user?.legacy
                        ? "使用部署配置"
                        : "待配置"}
                  </dd>
                </div>
              </dl>
              <div className={styles.softInfo}>
                分析时，所选资料会发送至模型服务商并使用对应额度。
              </div>
              <AccountMenu variant="settings" />
            </div>
          </section>
          <section className={styles.settingsCard}>
            <div className={styles.panelHeading}>
              <h3>
                <FolderOpen size={17} />
                工作区与数据
              </h3>
            </div>
            <div className={styles.settingsBody}>
              <label className={styles.formLabel}>
                默认研究主题
                <input
                  value={topic}
                  maxLength={500}
                  disabled={!settings || saving}
                  onChange={(event) => setTopic(event.target.value)}
                  placeholder={DEFAULT_RESEARCH_TOPIC}
                />
              </label>
              {loadFailed ? (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => {
                    setLoadFailed(false);
                    setLoadAttempt((n) => n + 1);
                  }}
                >
                  重新加载偏好
                </button>
              ) : !settings ? (
                <p role="status">正在读取偏好…</p>
              ) : (
                <>
                  <p className={styles.preferenceHint}>
                    {topic.trim()
                      ? "新导入的论文未指定主题时使用此项。已有论文的主题不变。"
                      : "请填写主题，或恢复默认设置。"}
                  </p>
                  <div className={styles.preferenceActions}>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      disabled={
                        saving ||
                        !topic.trim() ||
                        topic.trim() === settings.defaultTopic
                      }
                      onClick={() => void saveSettings()}
                    >
                      <Check size={15} />
                      {saving && !confirmReset ? "正在保存…" : "保存偏好"}
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      disabled={saving}
                      onClick={() => setConfirmReset(true)}
                    >
                      <RotateCcw size={15} />
                      恢复默认设置
                    </button>
                    {returnPaper && (
                      <button
                        type="button"
                        className={styles.skipToQuestion}
                        onClick={resumeReading}
                      >
                        返回阅读
                      </button>
                    )}
                  </div>
                </>
              )}
              <div className={styles.dataLocation}>
                <span>数据保存位置</span>
                <code>服务器个人工作区</code>
              </div>
            </div>
          </section>
          <section className={styles.settingsCard}>
            <div className={styles.panelHeading}>
              <h3>
                <ShieldCheck size={17} />
                备份与导出
              </h3>
            </div>
            <div className={styles.settingsBody}>
              <div className={styles.actionRow}>
                <a
                  href="/api/research/export?format=markdown"
                  download
                  className={styles.secondaryButton}
                >
                  导出 Markdown
                </a>
              </div>
              <div className={styles.softInfo}>
                可下载工作区研究笔记。完整备份与恢复请联系管理员。
              </div>
            </div>
          </section>
        </div>
      )}
      {confirmReset && (
        <Modal
          title="恢复默认设置？"
          onClose={() => {
            if (!saving) setConfirmReset(false);
          }}
        >
          <div className={styles.modalBody}>
            <p>
              默认主题将恢复为“{DEFAULT_RESEARCH_TOPIC}
              ”，本机阅读区将恢复默认分栏，助手字号调回中号。
            </p>
            <p>已有论文、笔记、对话与个人模型密钥都会保留。</p>
          </div>
          <div className={styles.modalFooter}>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={saving}
              onClick={() => setConfirmReset(false)}
            >
              取消
            </button>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={saving}
              onClick={() => void saveSettings(true)}
            >
              {saving ? "正在恢复…" : "确认恢复"}
            </button>
          </div>
        </Modal>
      )}
      {selected && (
        <Modal
          title={runLabels[selected.status]}
          subtitle={
            papers.find((paper) => paper.id === selected.paperId)?.title
          }
          onClose={() => setSelected(null)}
          wide
        >
          <div className={styles.modalBody}>
            <h3>{studyLabel(selected.question) ?? selected.question}</h3>
            <div className={styles.articleBody}>
              {isPaperReport(selected.mode) &&
              !currentReport(
                selected,
                selected.paperId,
                papers.find(
                  (item) => item.id === selected.paperId && !item.trashedAt,
                )?.contentRevision,
              ) ? (
                selected.status === "completed" ? (
                  <ArchivedReport key={selected.id} run={selected} />
                ) : (
                  <p>
                    {selected.error
                      ? readerError(selected.error)
                      : isRunActive(selected)
                        ? "正在生成并核对原文，完成后可查看结果。"
                        : "本次没有生成可核验的内容。"}
                  </p>
                )
              ) : (
                <StudyMarkdown
                  content={
                    selected.answer || selected.error || "任务还没有生成结果。"
                  }
                />
              )}
            </div>
            <button
              className={styles.secondaryButton}
              onClick={() => {
                onOpenSource({ paperId: selected.paperId });
                setSelected(null);
              }}
            >
              <BookOpen size={14} />
              返回论文
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

"use client";

import type { ResearchPaper } from "@/lib/research/types";
import { useAccountUser, usePdfLimit } from "./account/AccountGate";
import {
  Check,
  ChevronDown,
  FileText,
  Grid2X2,
  Layers3,
  LayoutList,
  LoaderCircle,
  NotebookPen,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import {
  displayDate,
  errorText,
  patchJson,
  postJson,
  researchApi,
  type WorkspaceSnapshot,
} from "./api";
import { EmptyState, Modal } from "./ResearchUi";
import styles from "./styles";
import {
  filterAndSortPapers,
  libraryTagOptions,
  type LibraryReadFilter,
  type LibrarySort,
} from "./library/filters";
import filterStyles from "./library/filters.module.css";
import coverStyles from "./library/cover.module.css";
import { PaperCover } from "./library/PaperCover";
import { PaperTrashModal, RemovePaperModal } from "./library/PaperTrash";
import trashStyles from "./library/trash.module.css";
import { uploadPendingPdfs } from "./library/upload-queue";
import metadataStyles from "./library/metadata.module.css";

function useNeedsModelKey() {
  const user = useAccountUser();
  return !!user && !user.legacy && !user.configured;
}

export function LibraryView({
  data,
  topic,
  setTopic,
  onUpload,
  onOpen,
  onRefresh,
  notify,
}: {
  data: WorkspaceSnapshot;
  topic: string;
  setTopic(value: string): void;
  onUpload(): void;
  onOpen(paper: ResearchPaper): void;
  onRefresh(): Promise<void>;
  onNotes(): void;
  onGraph(): void;
  notify(message: string, error?: boolean): void;
}) {
  const [filter, setFilter] = useState<LibraryReadFilter>("all");
  const needsKey = useNeedsModelKey();
  const [query, setQuery] = useState("");
  const [layout, setLayout] = useState("grid");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [sort, setSort] = useState<LibrarySort>("added");
  const [importing, setImporting] = useState(false);
  const [edit, setEdit] = useState<ResearchPaper | null>(null);
  const [saving, setSaving] = useState(false);
  const [recognizing, setRecognizing] = useState(false);
  const [removeId, setRemoveId] = useState("");
  const [trashOpen, setTrashOpen] = useState(false);
  const topics = [
    "全部文献",
    ...new Set(data.papers.map((paper) => paper.topic)),
  ];
  const tagOptions = libraryTagOptions(data.papers);
  const currentTopic = topics.includes(topic) ? topic : "全部文献";
  const removingPaper = data.papers.find((paper) => paper.id === removeId);
  const noteCounts = new Map<string, number>();
  for (const note of data.notes)
    noteCounts.set(note.paperId, (noteCounts.get(note.paperId) ?? 0) + 1);
  const filtered = filterAndSortPapers(data.papers, {
    topic: currentTopic,
    readStatus: filter,
    query,
    tags: selectedTags,
    sort,
  });
  const hasFilters =
    filter !== "all" ||
    currentTopic !== "全部文献" ||
    !!query.trim() ||
    selectedTags.length > 0;
  function clearFilters() {
    setFilter("all");
    setTopic("全部文献");
    setQuery("");
    setSelectedTags([]);
  }
  async function examples() {
    setImporting(true);
    try {
      await postJson("/examples/import", {});
      await onRefresh();
      notify("示例论文已导入，可以开始阅读。");
    } catch (error) {
      notify(errorText(error), true);
    } finally {
      setImporting(false);
    }
  }
  async function updatePaper(event: FormEvent) {
    event.preventDefault();
    if (!edit) return;
    setSaving(true);
    try {
      await patchJson("/papers/" + edit.id, {
        title: edit.title,
        authors: edit.authors,
        year: edit.year,
        topic: edit.topic,
        tags: edit.tags,
        readStatus: edit.readStatus,
        version: edit.version,
      });
      await onRefresh();
      setEdit(null);
      notify("论文信息已更新。");
    } catch (error) {
      notify(errorText(error), true);
    } finally {
      setSaving(false);
    }
  }
  async function recognizeEdit() {
    if (!edit || saving || recognizing) return;
    const original = data.papers.find((paper) => paper.id === edit.id);
    setRecognizing(true);
    try {
      const result = await postJson<{ paper: ResearchPaper }>(
        "/papers/" + edit.id + "/metadata",
        { version: edit.version, retry: true },
      );
      setEdit((current) =>
        current?.id === result.paper.id
          ? {
              ...result.paper,
              title:
                original && current.title !== original.title
                  ? current.title
                  : result.paper.title,
              authors:
                original && current.authors !== original.authors
                  ? current.authors
                  : result.paper.authors,
              year:
                original && current.year !== original.year
                  ? current.year
                  : result.paper.year,
              topic: current.topic,
              tags: current.tags,
              readStatus: current.readStatus,
            }
          : current,
      );
      await onRefresh().catch(() => undefined);
      notify(result.paper.metadataExtraction?.message || "论文信息已更新。");
    } catch (cause) {
      notify(errorText(cause), true);
    } finally {
      setRecognizing(false);
    }
  }
  return (
    <div className={styles.libraryPage}>
      <div className={styles.welcomeHeading}>
        <h1>文献库</h1>
        <div className={styles.actionRow}>
          <button
            className={styles.textButton}
            onClick={() => setTrashOpen(true)}
          >
            <Trash2 size={15} aria-hidden="true" />
            回收站
          </button>
          <button
            className={styles.textButton}
            disabled={importing}
            onClick={() => void examples()}
          >
            <Layers3 size={15} />
            {importing ? "正在导入…" : "导入示例"}
          </button>
          <div className={styles.layoutSwitch}>
            <button
              className={layout === "grid" ? styles.layoutActive : ""}
              onClick={() => setLayout("grid")}
              aria-label="网格视图"
              aria-pressed={layout === "grid"}
            >
              <Grid2X2 size={16} />
            </button>
            <button
              className={layout === "list" ? styles.layoutActive : ""}
              onClick={() => setLayout("list")}
              aria-label="列表视图"
              aria-pressed={layout === "list"}
            >
              <LayoutList size={17} />
            </button>
          </div>
          <button className={styles.primaryButton} onClick={onUpload}>
            <Plus size={17} />
            导入论文
          </button>
        </div>
      </div>
      <div className={styles.filterToolbar}>
        <div className={styles.filterTabs}>
          {[
            ["all", "全部文献"],
            ["unread", "未阅读"],
            ["reading", "阅读中"],
            ["finished", "已读完"],
          ].map(([value, label]) => (
            <button
              key={value}
              className={filter === value ? styles.filterActive : ""}
              onClick={() => setFilter(value as LibraryReadFilter)}
              aria-pressed={filter === value}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={styles.libraryFilters}>
          <select
            value={currentTopic}
            onChange={(event) => setTopic(event.target.value)}
            aria-label="筛选研究主题"
          >
            {topics.map((label) => (
              <option key={label}>{label}</option>
            ))}
          </select>
          <div className={styles.fieldWithIcon}>
            <Search size={15} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索当前文献…"
              aria-label="搜索文献库"
            />
          </div>
        </div>
      </div>
      <div className={filterStyles.utilityRow}>
        <div className={filterStyles.filterGroup}>
          {tagOptions.length > 0 && (
            <details className={filterStyles.tagMenu}>
              <summary>
                <Tag size={13} aria-hidden="true" />
                筛选标签
                {selectedTags.length > 0 && <span>{selectedTags.length}</span>}
                <ChevronDown size={13} aria-hidden="true" />
              </summary>
              <div className={filterStyles.tagPopover}>
                <p>多选时，论文需同时具备全部所选标签。</p>
                <div className={filterStyles.tagOptions}>
                  {tagOptions.map((tag) => (
                    <label key={tag.label}>
                      <input
                        type="checkbox"
                        aria-label={"筛选标签：" + tag.label}
                        checked={selectedTags.includes(tag.label)}
                        onChange={(event) =>
                          setSelectedTags((current) =>
                            event.target.checked
                              ? [...current, tag.label]
                              : current.filter((value) => value !== tag.label),
                          )
                        }
                      />
                      <span>{tag.label}</span>
                      <small>{tag.count}</small>
                    </label>
                  ))}
                </div>
              </div>
            </details>
          )}
          <span className={filterStyles.resultCount} aria-live="polite">
            {hasFilters
              ? `找到 ${filtered.length} 篇，共 ${data.papers.length} 篇`
              : `共 ${data.papers.length} 篇文献`}
          </span>
          {hasFilters && (
            <button className={filterStyles.clear} onClick={clearFilters}>
              清除筛选
            </button>
          )}
        </div>
        <label className={filterStyles.sort}>
          <span>排序</span>
          <select
            aria-label="文献排序"
            value={sort}
            onChange={(event) => setSort(event.target.value as LibrarySort)}
          >
            <option value="added">最近导入</option>
            <option value="updated">最近更新</option>
            <option value="title">标题 A–Z</option>
          </select>
        </label>
      </div>
      {selectedTags.length > 0 && (
        <div className={filterStyles.selectedTags}>
          <span>同时包含</span>
          {selectedTags.map((tag) => (
            <button
              key={tag}
              onClick={() =>
                setSelectedTags((current) =>
                  current.filter((value) => value !== tag),
                )
              }
              aria-label={"移除标签筛选：" + tag}
            >
              {tag}
              <X size={12} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      <div className={layout === "grid" ? styles.paperGrid : styles.paperList}>
        {filtered.map((paper) => (
          <article key={paper.id} className={styles.paperCard}>
            <button
              className={`${styles.paperMain} ${layout === "grid" ? coverStyles.gridMain : coverStyles.listMain}`}
              title={"打开阅读：" + paper.title}
              onClick={() => onOpen(paper)}
            >
              <PaperCover paper={paper} compact={layout === "list"} />
              <div className={styles.paperContent}>
                <div className={styles.paperCardMeta}>
                  <span className={styles.paperTopic}>{paper.topic}</span>
                  <span
                    className={
                      paper.readStatus === "reading"
                        ? styles.readingTag
                        : paper.readStatus === "finished"
                          ? styles.confirmedTag
                          : styles.unreadTag
                    }
                  >
                    {paper.readStatus === "reading"
                      ? "阅读中"
                      : paper.readStatus === "finished"
                        ? "已读完"
                        : "未阅读"}
                  </span>
                </div>
                <h3>{paper.title}</h3>
                <div className={metadataStyles.bibliographicLine}>
                  <p className={styles.paperAuthors} title={paper.authors}>
                    {paper.authors || "作者信息待补充"}
                  </p>
                  {paper.year && <span>{paper.year}</span>}
                </div>
                <div className={styles.paperTags}>
                  {paper.tags
                    .filter((tag) => tag !== paper.topic)
                    .slice(0, 3)
                    .map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                </div>
              </div>
            </button>
            <footer>
              <span>
                <NotebookPen size={12} />
                {noteCounts.get(paper.id) ?? 0} 条笔记<span>·</span>
                {displayDate(paper.updatedAt)}
              </span>
              <div className={trashStyles.cardActions}>
                <button
                  onClick={() => setEdit({ ...paper })}
                  aria-label={"编辑论文信息：" + paper.title}
                >
                  编辑信息
                </button>
                <button
                  className={trashStyles.removeButton}
                  onClick={() => setRemoveId(paper.id)}
                  aria-label={"删除论文：" + paper.title}
                >
                  <Trash2 size={12} aria-hidden="true" />
                  删除
                </button>
              </div>
            </footer>
          </article>
        ))}
      </div>
      {!filtered.length && data.papers.length > 0 && (
        <EmptyState
          title="这个范围里还没有论文"
          description="换一个标签、阅读状态、主题或关键词，或点击“清除筛选”。"
        />
      )}
      {data.papers.length === 0 && (
        <EmptyState
          title="文献库为空"
          description="点击“导入示例”试读，或导入自己的 PDF。打开论文后，可以问阅读助手“作者的主要观点是什么？请标明页码。”"
        />
      )}

      {removingPaper && (
        <RemovePaperModal
          paper={removingPaper}
          onClose={() => setRemoveId("")}
          onRefresh={onRefresh}
          notify={notify}
          onRemoved={() => {
            setEdit(null);
            const remaining = data.papers.filter(
              (paper) => paper.id !== removeId,
            );
            if (!remaining.some((paper) => paper.topic === topic))
              setTopic("全部文献");
            const remainingTags = new Set(
              libraryTagOptions(remaining).map((tag) => tag.label),
            );
            setSelectedTags((current) =>
              current.filter((tag) => remainingTags.has(tag)),
            );
          }}
        />
      )}
      {trashOpen && (
        <PaperTrashModal
          onClose={() => setTrashOpen(false)}
          onRefresh={onRefresh}
          notify={notify}
        />
      )}

      {edit && (
        <Modal
          title="整理论文信息"
          onClose={() => !recognizing && !saving && setEdit(null)}
        >
          <form onSubmit={(event) => void updatePaper(event)}>
            <div className={styles.modalBody}>
              <div className={metadataStyles.metadataActions}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={saving || recognizing || needsKey}
                  onClick={() => void recognizeEdit()}
                >
                  {recognizing ? (
                    <LoaderCircle size={14} className={styles.spin} />
                  ) : (
                    <Sparkles size={14} />
                  )}
                  {recognizing ? "正在识别…" : "自动识别论文信息"}
                </button>
                <p role="status">
                  {needsKey
                    ? "自动识别需要在右上角个人账户中配置模型密钥。也可直接编辑下方信息。"
                    : edit.metadataExtraction?.message ||
                      "保留已手动填写的信息。"}
                </p>
              </div>
              <label className={styles.formLabel}>
                论文标题
                <input
                  required
                  value={edit.title}
                  disabled={saving || recognizing}
                  onChange={(event) =>
                    setEdit({ ...edit, title: event.target.value })
                  }
                />
              </label>
              <div className={styles.formColumns}>
                <label className={styles.formLabel}>
                  作者
                  <input
                    value={edit.authors}
                    disabled={saving || recognizing}
                    onChange={(event) =>
                      setEdit({ ...edit, authors: event.target.value })
                    }
                  />
                </label>
                <label className={styles.formLabel}>
                  年份
                  <input
                    value={edit.year}
                    disabled={saving || recognizing}
                    onChange={(event) =>
                      setEdit({ ...edit, year: event.target.value })
                    }
                  />
                </label>
              </div>
              <label className={styles.formLabel}>
                研究主题
                <input
                  value={edit.topic}
                  disabled={saving || recognizing}
                  onChange={(event) =>
                    setEdit({ ...edit, topic: event.target.value })
                  }
                />
              </label>
              <label className={styles.formLabel}>
                标签 · 用逗号分隔
                <input
                  value={edit.tags.join("，")}
                  disabled={saving || recognizing}
                  onChange={(event) =>
                    setEdit({
                      ...edit,
                      tags: event.target.value
                        .split(/[,，]/)
                        .map((tag) => tag.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </label>
              <label className={styles.formLabel}>
                阅读状态
                <select
                  value={edit.readStatus}
                  disabled={saving || recognizing}
                  onChange={(event) =>
                    setEdit({
                      ...edit,
                      readStatus: event.target
                        .value as ResearchPaper["readStatus"],
                    })
                  }
                >
                  <option value="unread">未阅读</option>
                  <option value="reading">阅读中</option>
                  <option value="finished">已读完</option>
                </select>
              </label>
            </div>
            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => setEdit(null)}
                disabled={saving || recognizing}
              >
                取消
              </button>
              <button
                type="submit"
                className={styles.primaryButton}
                disabled={saving || recognizing}
              >
                {saving ? "保存中…" : "保存信息"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

export function UploadModal({
  onReady,
  onClose,
  onRefresh,
  notify,
}: {
  onReady(paperId: string): void;
  onClose(): void;
  onRefresh(): Promise<void>;
  notify(message: string, error?: boolean): void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [topic, setTopic] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failure, setFailure] = useState("");
  const [dragging, setDragging] = useState(false);
  const [autoMetadata, setAutoMetadata] = useState(true);
  const maxPdfMB = usePdfLimit();
  const needsKey = useNeedsModelKey();
  const [stage, setStage] = useState("");
  const [metadataMessages, setMetadataMessages] = useState(
    () => new Map<File, string>(),
  );
  const input = useRef<HTMLInputElement>(null);
  const uploadLock = useRef(false);
  const uploaded = useRef(new Set<File>());
  const [completedFiles, setCompletedFiles] = useState(() => new Set<File>());
  const pendingCount = files.filter((file) => !completedFiles.has(file)).length;
  function addFiles(list: FileList | File[]) {
    if (uploadLock.current) return;
    const selected = Array.from(list).filter((file) =>
      file.name.toLowerCase().endsWith(".pdf"),
    );
    if (selected.length !== list.length)
      notify("目前支持 PDF 文件，请选择 .pdf 文档。", true);
    if (selected.some((file) => file.size > maxPdfMB * 1024 * 1024)) {
      notify(`单篇 PDF 请控制在 ${maxPdfMB} MB 内。`, true);
      return;
    }
    setFiles((current) => [
      ...current,
      ...selected.filter(
        (file) =>
          !current.some(
            (old) => old.name === file.name && old.size === file.size,
          ),
      ),
    ]);
  }
  async function upload() {
    const pending = files.filter((file) => !uploaded.current.has(file));
    if (!pending.length || uploadLock.current) return;
    uploadLock.current = true;
    setUploading(true);
    setFailure("");
    let count = 0;
    let currentFile = "";
    let metadataFailures = 0;
    let lastPaperId = "";
    try {
      await uploadPendingPdfs(
        pending,
        uploaded.current,
        async (file) => {
          currentFile = file.name;
          setStage(file.name + "：正在保存 PDF…");
          const form = new FormData();
          form.set("file", file);
          if (topic.trim()) form.set("topic", topic.trim());
          const imported = await researchApi<{
            paper: ResearchPaper;
            imported?: boolean;
          }>("/papers", { method: "POST", body: form });
          lastPaperId = imported.paper.id;
          if (
            !needsKey &&
            autoMetadata &&
            imported.imported !== false &&
            !imported.paper.metadataExtraction
          ) {
            setStage(file.name + "：正在识别题名、作者和年份…");
            try {
              const identified = await postJson<{ paper: ResearchPaper }>(
                "/papers/" + imported.paper.id + "/metadata",
                { version: imported.paper.version },
              );
              const extraction = identified.paper.metadataExtraction;
              if (extraction?.status !== "ready") metadataFailures++;
              setMetadataMessages((current) =>
                new Map(current).set(
                  file,
                  extraction?.message || "已导入，信息待补全。",
                ),
              );
            } catch {
              metadataFailures++;
              setMetadataMessages((current) =>
                new Map(current).set(
                  file,
                  "PDF已导入，可在编辑信息中重试识别。",
                ),
              );
            }
          } else if (imported.imported === false) {
            setMetadataMessages((current) =>
              new Map(current).set(file, "已在文献库，未重复导入或识别。"),
            );
          }
        },
        () => {
          count++;
          setCompletedFiles(new Set(uploaded.current));
          setProgress(uploaded.current.size);
        },
      );
      try {
        await onRefresh();
        if (lastPaperId) onReady(lastPaperId);
        notify(
          "已导入 " +
            uploaded.current.size +
            " 篇论文。" +
            (metadataFailures ? "部分书目信息可在编辑信息中重试。" : ""),
        );
      } catch {
        notify("论文已导入，请刷新页面更新文献库。", true);
      }
      setStage("");
      if (metadataFailures)
        setFailure(
          "PDF已导入。部分论文信息待补全，可在文献库的“编辑信息”中重试识别。",
        );
      else onClose();
    } catch (error) {
      setFailure(currentFile + "：" + errorText(error));
      await onRefresh().catch(() => undefined);
      notify(
        (count ? "已导入 " + count + " 篇。" : "") + errorText(error),
        true,
      );
    } finally {
      uploadLock.current = false;
      setUploading(false);
      setStage("");
    }
  }
  return (
    <Modal
      title="导入研究论文"
      onClose={() => {
        if (!uploading) onClose();
      }}
    >
      <div className={styles.modalBody}>
        <input
          ref={input}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          className={styles.hiddenInput}
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <button
          className={dragging ? styles.dropzoneActive : styles.dropzone}
          disabled={uploading}
          onClick={() => input.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            addFiles(event.dataTransfer.files);
          }}
        >
          <span>
            <Upload size={27} />
          </span>
          <strong>将 PDF 拖到这里，或点击选择</strong>
          <p>支持多篇导入 · 单篇不超过 {maxPdfMB} MB</p>
        </button>
        {files.length > 0 && (
          <div className={styles.uploadFiles}>
            {files.map((file, index) => (
              <div key={file.name + ":" + file.size}>
                <FileText size={17} />
                <span>
                  {file.name}
                  <small>{(file.size / 1024 / 1024).toFixed(1)} MB</small>
                  {metadataMessages.has(file) && (
                    <small>{metadataMessages.get(file)}</small>
                  )}
                </span>
                {completedFiles.has(file) ? (
                  <Check size={16} aria-label="已导入" />
                ) : (
                  <button
                    disabled={uploading}
                    onClick={() =>
                      setFiles(files.filter((_, at) => at !== index))
                    }
                    aria-label={"移除 " + file.name}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {failure && (
          <p className={trashStyles.error} role="alert">
            {failure}
          </p>
        )}
        {stage && (
          <p className={metadataStyles.uploadStage} role="status">
            {stage}
          </p>
        )}
        <label className={metadataStyles.metadataChoice}>
          <input
            type="checkbox"
            checked={!needsKey && autoMetadata}
            disabled={uploading || needsKey}
            onChange={(event) => setAutoMetadata(event.target.checked)}
          />
          <span>
            自动识别论文信息
            <small>
              {needsKey
                ? "可直接导入和阅读。需要自动识别时，请在右上角个人账户中配置模型密钥。"
                : "将前两页文字发送至当前账户的模型，使用对应接口额度。"}
            </small>
          </span>
        </label>
        <label className={styles.formLabel}>
          研究主题 <span>选填</span>
          <input
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
            placeholder="留空使用工作区默认主题"
            maxLength={500}
            disabled={uploading}
          />
        </label>
        <div className={styles.softInfo}>
          <ShieldCheck size={15} />
          PDF 会保存到当前工作区。请只上传有权使用的资料，先移除个人敏感信息。
        </div>
      </div>
      <div className={styles.modalFooter}>
        <button
          className={styles.secondaryButton}
          disabled={uploading}
          onClick={onClose}
        >
          {progress > 0 ? "关闭" : "取消"}
        </button>
        <button
          className={styles.primaryButton}
          disabled={!pendingCount || uploading}
          onClick={() => void upload()}
        >
          {uploading ? (
            <LoaderCircle size={15} className={styles.spin} />
          ) : (
            <Upload size={15} />
          )}
          {uploading
            ? "正在导入 " +
              Math.min(progress + 1, files.length) +
              " / " +
              files.length
            : failure && pendingCount
              ? "重试剩余 " + pendingCount + " 篇"
              : pendingCount
                ? "导入 " + pendingCount + " 篇论文"
                : "导入论文"}
        </button>
      </div>
    </Modal>
  );
}

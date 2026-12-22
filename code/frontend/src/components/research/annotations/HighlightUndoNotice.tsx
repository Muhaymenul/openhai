import type { HighlightNotice } from "./useQuickHighlight";
import styles from "./selection.module.css";
export function HighlightUndoNotice({
  notice,
  busy,
  pendingPage,
  unconfirmedPage,
  onRetry,
  onUndo,
  onDismiss,
}: {
  notice: HighlightNotice | null;
  busy: boolean;
  pendingPage?: number;
  unconfirmedPage?: number;
  onRetry(): void;
  onUndo(): void;
  onDismiss(): void;
}) {
  if (pendingPage)
    return (
      <div className={styles.notice} role="status">
        正在同步第 {pendingPage} 页高亮…
      </div>
    );
  if (unconfirmedPage)
    return (
      <div className={styles.notice} role="alert">
        <span>第 {unconfirmedPage} 页高亮待确认</span>
        <button type="button" onClick={onRetry} disabled={busy}>
          重试保存
        </button>
        <button
          type="button"
          className={styles.dismiss}
          onClick={onDismiss}
          aria-label="关闭提示并放弃重试本次高亮"
        >
          ×
        </button>
      </div>
    );
  if (!notice) return null;
  return (
    <div className={styles.notice}>
      <span role="status">
        {notice.created ? "高亮已保存" : "此处已有高亮"} · 第{" "}
        {notice.annotation.page} 页
      </span>
      {notice.created && (
        <button type="button" onClick={onUndo} disabled={busy}>
          {busy ? "撤销中…" : "撤销"}
        </button>
      )}
      <button
        type="button"
        className={styles.dismiss}
        onClick={onDismiss}
        disabled={busy}
        aria-label="关闭高亮保存提示"
      >
        ×
      </button>
    </div>
  );
}

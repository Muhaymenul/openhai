"use client";

import { useRef, useState } from "react";
import type { ResearchNote } from "@/lib/research/types";
import { errorText, uncertainWrite } from "../api";
import { Modal } from "../ResearchUi";
import styles from "../styles";
import local from "./learning.module.css";
import { deleteSavedNote } from "./delete-items";

export function DeleteDialog({
  title,
  subject,
  explanation,
  onClose,
  onConfirm,
}: {
  title: string;
  subject: string;
  explanation: string;
  onClose(): void;
  onConfirm(): Promise<void>;
}) {
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  function cancel() {
    if (!locked.current) onClose();
  }
  async function confirm() {
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setError("");
    try {
      await onConfirm();
      onClose();
    } catch (cause) {
      setError(
        uncertainWrite(cause)
          ? "网络未能确认删除结果，请先刷新列表核对。"
          : errorText(cause),
      );
      locked.current = false;
      setPending(false);
    }
  }
  return (
    <Modal title={title} onClose={cancel}>
      <div className={styles.modalBody}>
        <strong className={local.deleteSubject}>{subject}</strong>
        <p>{explanation}删除后无法恢复。</p>
        {error && (
          <p className={local.error} role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={styles.modalFooter}>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={cancel}
          disabled={pending}
        >
          取消
        </button>
        <button
          type="button"
          className={styles.dangerButton}
          onClick={() => void confirm()}
          disabled={pending}
        >
          {pending ? "正在删除…" : "确认删除"}
        </button>
      </div>
    </Modal>
  );
}

export function DeleteNoteDialog({
  note,
  onClose,
  onDeleted,
  notify,
}: {
  note: ResearchNote;
  onClose(): void;
  onDeleted(id: string): Promise<void>;
  notify(message: string, error?: boolean): void;
}) {
  return (
    <DeleteDialog
      title="删除笔记"
      subject={note.title}
      explanation="将删除这份笔记、历史版本及本浏览器中对应的草稿。原论文、批注和已生成的复习题都会保留。"
      onClose={onClose}
      onConfirm={async () => {
        await deleteSavedNote(note);
        try {
          await onDeleted(note.id);
          notify("笔记已删除。");
        } catch {
          notify("笔记已删除，列表暂未刷新，请重新载入。", true);
        }
      }}
    />
  );
}

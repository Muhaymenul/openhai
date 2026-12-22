"use client";

import { useEffect, useRef, useState } from "react";
import type {
  ResearchAnnotation,
  ResearchPaper,
  ResearchSelection,
} from "@/lib/research/types";
import {
  errorText,
  researchApi,
  uncertainWrite,
  type PaperDetail,
} from "../api";
import {
  highlightRequest,
  submitAnnotation,
  type SavedAnnotation,
} from "./annotation-sync";

type Mark = {
  selection: ResearchSelection;
  request: ReturnType<typeof highlightRequest>;
};

export interface HighlightNotice {
  annotation: ResearchAnnotation;
  pdfEtag: string;
  created: boolean;
}

export function useQuickHighlight({
  paper,
  detail,
  color = "#f6c84c",
  beforeWrite,
  onSaved,
  notify,
}: {
  paper: ResearchPaper;
  detail: PaperDetail | null;
  color?: string;
  beforeWrite(): boolean;
  onSaved(
    result?: SavedAnnotation,
    selection?: ResearchSelection,
  ): Promise<void>;
  notify(message: string, error?: boolean): void;
}) {
  const [saving, setSaving] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [notice, setNotice] = useState<HighlightNotice | null>(null);
  const locked = useRef(false);
  const [unconfirmed, setUnconfirmed] = useState<Mark | null>(null);
  const [pending, setPending] = useState<Mark | null>(null);
  useEffect(() => {
    if (
      !notice ||
      saving ||
      undoing ||
      !detail?.paper.pdfEtag ||
      notice.pdfEtag === detail.paper.pdfEtag
    )
      return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled)
        setNotice((current) =>
          current?.pdfEtag === notice.pdfEtag ? null : current,
        );
    });
    return () => {
      cancelled = true;
    };
  }, [notice, saving, undoing, detail?.paper.pdfEtag]);
  async function save(selection: ResearchSelection) {
    if (locked.current) return;
    if (!selection.rects?.length) {
      notify("请在 PDF 原文中选中文字后高亮。", true);
      return;
    }
    if (unconfirmed) {
      notify("请先重试或关闭上一条高亮的保存提示。", true);
      return;
    }
    await submit({
      selection,
      request: highlightRequest(detail?.paper ?? paper, selection, color),
    });
  }

  async function submit(mark: Mark) {
    if (locked.current || !beforeWrite() || mark.request.paperId !== paper.id)
      return;
    locked.current = true;
    setSaving(true);
    setPending(mark);
    try {
      // Retry the original request verbatim, including its action ID and
      // conditional PDF version. Do not regenerate it from a later selection.
      const result = await submitAnnotation(mark.request);
      const created = result.created !== false;
      setUnconfirmed(null);
      setNotice({
        annotation: result.annotation,
        pdfEtag: result.paper.pdfEtag,
        created,
      });
      try {
        await onSaved(result, mark.selection);
      } catch {
        notify("高亮已保存，列表暂未刷新，请重新打开论文核对。", true);
        return;
      }
      notify(created ? "高亮已保存。" : "此处已有高亮，可直接添加想法。");
    } catch (error) {
      const uncertain = uncertainWrite(error);
      setUnconfirmed(uncertain ? mark : null);
      notify(
        uncertain ? "连接中断，高亮保存结果待确认。" : errorText(error),
        true,
      );
    } finally {
      locked.current = false;
      setPending(null);
      setSaving(false);
    }
  }
  async function undo() {
    if (locked.current || !notice?.created || !beforeWrite()) return;
    const target = notice;
    locked.current = true;
    setUndoing(true);
    try {
      await researchApi(
        "/annotations/" + encodeURIComponent(target.annotation.id),
        {
          method: "DELETE",
          body: JSON.stringify({
            version: target.annotation.version,
            pdfEtag: target.pdfEtag,
          }),
        },
      );
      setNotice(null);
      try {
        await onSaved();
      } catch {
        notify("已撤销高亮，列表暂未刷新，请重新打开论文核对。", true);
        return;
      }
      notify("已撤销本次高亮。");
    } catch (error) {
      notify("未撤销高亮：" + errorText(error), true);
    } finally {
      locked.current = false;
      setUndoing(false);
    }
  }
  return {
    saving,
    save,
    notice,
    undoing,
    undo,
    pending,
    unconfirmed,
    retry: () => unconfirmed && submit(unconfirmed),
    dismiss: () => {
      if (unconfirmed) setUnconfirmed(null);
      else setNotice(null);
    },
  };
}

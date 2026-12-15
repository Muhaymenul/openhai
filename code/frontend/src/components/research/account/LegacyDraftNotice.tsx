import { useState, type ReactNode } from "react";
import {
  legacyDrafts,
  removeLegacyDrafts,
  restoreLegacyDrafts,
} from "./account";
import styles from "./account.module.css";

// Mounted only after the server identifies the authenticated legacy owner.
export function LegacyDraftNotice({ children }: { children: ReactNode }) {
  const [show, setShow] = useState(() => {
    try {
      return legacyDrafts(window.localStorage).length > 0;
    } catch {
      return false;
    }
  });
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState("");
  if (!show) return children;

  function act(action: "restore" | "download" | "remove") {
    try {
      const storage = window.localStorage;
      if (action === "restore") {
        const conflicts = restoreLegacyDrafts(storage);
        setResult(
          conflicts
            ? "已恢复可用草稿。存在同名新稿的内容已跳过，可导出旧版备份核对。"
            : "已恢复到当前浏览器。进入工作区后请逐项保存，旧版备份会保留至手动清理。",
        );
      } else if (action === "download") {
        const data = JSON.stringify(
          Object.fromEntries(legacyDrafts(storage)),
          null,
          2,
        );
        const link = document.createElement("a");
        link.href = URL.createObjectURL(
          new Blob([data], { type: "application/json" }),
        );
        link.download = "教研阅记-旧版草稿备份.json";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      } else {
        removeLegacyDrafts(storage);
        setShow(false);
      }
    } catch {
      setResult("浏览器存储操作失败，请检查可用空间后重试。");
    }
  }

  return (
    <main className={styles.wait}>
      <section className={styles.archive}>
        <h1>发现旧版草稿</h1>
        <p>
          此浏览器保存了升级前的笔记、问题或复习答案。草稿仅对旧工作区的管理员开放，
          恢复时会保留当前已有的同名草稿。
        </p>
        {result && <p role="status">{result}</p>}
        {confirm ? (
          <>
            <p>永久清除此浏览器的旧版备份？清除后将无法再次恢复，请先导出。</p>
            <button onClick={() => setConfirm(false)}>取消</button>
            <button onClick={() => act("remove")}>确认清理</button>
          </>
        ) : (
          <>
            <button onClick={() => act("restore")}>恢复旧版草稿</button>
            <button onClick={() => act("download")}>导出备份</button>
            <button onClick={() => setConfirm(true)}>清理旧版备份</button>
            <button className={styles.primary} onClick={() => setShow(false)}>
              {result ? "进入工作区" : "暂不处理，进入工作区"}
            </button>
          </>
        )}
      </section>
    </main>
  );
}

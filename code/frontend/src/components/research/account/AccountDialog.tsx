import { KeyRound, LogOut, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { requestAccount, type Account, type User } from "./account";
import styles from "./account.module.css";

type Action = "save" | "remove" | "logout";

export function AccountDialog({
  user,
  providers,
  onChange,
  onClose,
}: {
  user: User;
  providers: Account["providers"];
  onChange: (result: Account) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keyInput = useRef<HTMLInputElement>(null);
  const [id, setId] = useState(user.provider);
  const [confirm, setConfirm] = useState<Exclude<Action, "save"> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const provider = providers.find((item) => item.id === id) ?? providers[0];
  const model =
    provider?.id === user.provider && user.model ? user.model : provider?.model;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function ask(action: typeof confirm) {
    setConfirm(action);
    setError("");
    setStatus("");
  }

  async function execute(action: Action, body?: Record<string, string>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const result = await requestAccount(
        action === "save" ? "PUT" : action === "remove" ? "DELETE" : "POST",
        body,
      );
      if (keyInput.current) keyInput.current.value = "";
      setId(result.user?.provider ?? "");
      setStatus(action === "save" ? "个人密钥已保存。" : "个人密钥已移除。");
      setConfirm(null);
      onChange(result);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "操作失败，请稍后重试。",
      );
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!provider || confirm) return;
    const apiKey = keyInput.current?.value.trim();
    const name = String(
      new FormData(event.currentTarget).get("model") ?? "",
    ).trim();
    if (!apiKey || !name) {
      setError("请填写模型名称和个人 API 密钥。");
      return;
    }
    void execute("save", { provider: provider.id, model: name, apiKey });
  }

  return (
    <dialog
      className={styles.dialog}
      ref={dialog}
      aria-labelledby="account-settings-title"
      onCancel={(event) => {
        event.preventDefault();
        if (busy) return;
        if (confirm) ask(null);
        else onClose();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className={styles.heading}>
        <h2 id="account-settings-title">个人账户</h2>
        <button
          type="button"
          aria-label="关闭个人账户"
          onClick={onClose}
          disabled={busy}
        >
          <X size={20} />
        </button>
      </div>
      <div className={styles.identity}>
        <strong>{user.username}</strong>
        <button type="button" onClick={() => ask("logout")} disabled={busy}>
          <LogOut size={15} aria-hidden="true" />
          退出登录
        </button>
      </div>
      {confirm ? (
        <section className={styles.confirm} aria-live="polite">
          <h3>
            {confirm === "logout" ? "确认退出登录？" : "移除个人 API 密钥？"}
          </h3>
          <p>
            {confirm === "logout"
              ? "本浏览器中的其他标签页也会退出，未提交的草稿将清除。请先保存笔记和答题进度。"
              : user.legacy
                ? "移除后将使用部署时配置的模型。已有文献和笔记会保留。"
                : "移除后可继续阅读和批注。再次使用模型时需要重新填写密钥。"}
          </p>
          <div className={styles.actions}>
            <button type="button" onClick={() => ask(null)} disabled={busy}>
              取消
            </button>
            <button
              type="button"
              className={styles.danger}
              disabled={busy}
              onClick={() =>
                void execute(
                  confirm,
                  confirm === "logout" ? { action: "logout" } : undefined,
                )
              }
            >
              {busy
                ? "处理中…"
                : confirm === "logout"
                  ? "确认退出"
                  : "确认移除"}
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className={styles.keyHeading}>
            <KeyRound size={16} aria-hidden="true" />
            <h3>个人模型</h3>
            <span>{user.configured ? "已配置" : "未配置"}</span>
          </div>
          <p className={styles.description}>
            分析时，所选资料会发送至模型服务商并使用对应额度。
            {user.legacy && "未设置个人密钥时沿用部署配置。"}
          </p>
          {provider ? (
            <form className={styles.form} onSubmit={save}>
              <label>
                服务商
                <select
                  value={provider.id}
                  onChange={(event) => {
                    setId(event.target.value);
                    if (keyInput.current) keyInput.current.value = "";
                    setStatus("");
                    setError("");
                  }}
                >
                  {providers.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                模型名称
                <input
                  key={provider.id + model}
                  name="model"
                  defaultValue={model}
                  spellCheck={false}
                  required
                />
              </label>
              <label>
                API 密钥
                <input
                  type="password"
                  ref={keyInput}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    user.configured
                      ? "填写新密钥以更新配置"
                      : "粘贴个人 API 密钥"
                  }
                  required
                />
                <small>密钥保存至服务器，页面不会回显已保存的密钥。</small>
              </label>
              <button className={styles.primary} disabled={busy} type="submit">
                {busy ? "正在保存…" : "保存配置"}
              </button>
            </form>
          ) : (
            <p className={styles.description}>暂无可用服务商，请联系管理员。</p>
          )}
          {user.configured && (
            <button
              type="button"
              className={styles.remove}
              onClick={() => ask("remove")}
              disabled={busy}
            >
              移除个人密钥
            </button>
          )}
        </>
      )}
      {status && (
        <p className={styles.status} role="status">
          {status}
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </dialog>
  );
}

"use client";

import { UserRound } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  announceSession,
  requestAccount,
  SESSION_KEY,
  syncSession,
  type Account,
  type User,
} from "./account";
import { AccountDialog } from "./AccountDialog";
import { LegacyDraftNotice } from "./LegacyDraftNotice";
import { SignIn } from "./SignIn";
import { bindWorkspaceSession, RECHECK_SESSION } from "./session-fetch";
import styles from "./account.module.css";

const AccountContext = createContext<{
  user: User;
  maxPdfMB: number;
  open: () => void;
} | null>(null);

export function useAccountUser() {
  return useContext(AccountContext)?.user;
}

export function usePdfLimit() {
  return useContext(AccountContext)?.maxPdfMB ?? 100;
}

export function AccountMenu({
  variant = "avatar",
}: {
  variant?: "avatar" | "settings";
}) {
  const account = useContext(AccountContext);
  if (!account) return null;
  const { user, open } = account;
  if (variant === "settings") {
    return (
      <button
        type="button"
        className={styles.settings}
        onClick={open}
        aria-haspopup="dialog"
      >
        管理个人模型与密钥
      </button>
    );
  }
  return (
    <button
      type="button"
      className={styles.avatar}
      title={user.username + " · 账户与模型设置"}
      aria-label={"个人账户与模型设置，" + user.username}
      aria-haspopup="dialog"
      onClick={open}
    >
      <UserRound size={18} strokeWidth={1.7} aria-hidden="true" />
    </button>
  );
}

export function AccountGate({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  const tag = account?.user?.sessionTag ?? "";

  useEffect(() => {
    const abort = new AbortController();
    requestAccount("GET", undefined, abort.signal).then(
      (initial) => {
        if (abort.signal.aborted) return;
        const initialTag = initial.user?.sessionTag ?? "";
        if (!syncSession(initialTag)) {
          setMessage("浏览器存储空间不足，旧稿已保留。请腾出空间后重新进入。");
          return;
        }
        bindWorkspaceSession(initialTag);
        setAccount(initial);
      },
      () => {
        if (!abort.signal.aborted)
          setMessage("暂时无法连接工作区，请检查网络后重试。");
      },
    );
    return () => abort.abort();
  }, []);

  useEffect(() => {
    if (!account || message) return;
    let pending: AbortController | undefined;
    const lock = () => {
      pending?.abort();
      setMessage("登录状态已改变，请重新进入工作区。");
    };
    const check = () => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      requestAccount("GET", undefined, controller.signal).then(
        (latest) => {
          if (controller.signal.aborted) return;
          if ((latest.user?.sessionTag ?? "") !== tag) {
            syncSession(latest.user?.sessionTag ?? "");
            lock();
          } else if (JSON.stringify(latest) !== JSON.stringify(account)) {
            setAccount(latest);
          }
        },
        () => {
          // Keep unsaved changes available through temporary network failures.
          // The server requires this document's tag on every write.
        },
      );
    };
    const onVisible = () => {
      if (!document.hidden) check();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_KEY && (event.newValue ?? "") !== tag) lock();
    };
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel(SESSION_KEY);
      channel.onmessage = (event) => {
        if (event.data.tag !== tag) lock();
        else if (event.data.changed) check();
      };
    } catch {
      // Storage events also signal cross-tab changes.
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", check);
    window.addEventListener("online", check);
    window.addEventListener("focus", check);
    window.addEventListener(RECHECK_SESSION, check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      pending?.abort();
      channel?.close();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("online", check);
      window.removeEventListener("focus", check);
      window.removeEventListener(RECHECK_SESSION, check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [account, message, tag]);

  function changeSession(result: Account) {
    const nextTag = result.user?.sessionTag ?? "";
    if (nextTag === tag) {
      setAccount(result);
      announceSession(tag, true);
      return;
    }
    if (!syncSession(nextTag)) {
      setMessage("无法切换本机草稿，请腾出浏览器存储空间后重新进入。");
      return;
    }
    announceSession(nextTag);
    // A new document drops in-memory paper caches and stale URL parameters.
    setMessage("正在切换登录状态…");
    window.location.replace("/workspace");
  }

  if (!account || message) {
    return (
      <main className={styles.wait} role="status">
        {message || "正在打开教研阅记…"}
        {message && (
          <button
            className={styles.settings}
            onClick={() => window.location.replace("/workspace")}
          >
            重新进入
          </button>
        )}
      </main>
    );
  }
  if (!account.user)
    return <SignIn account={account} onSuccess={changeSession} />;
  return (
    <AccountContext.Provider
      value={{
        user: account.user,
        maxPdfMB: account.maxPdfMB,
        open: () => setOpen(true),
      }}
    >
      {account.user.legacy ? (
        <LegacyDraftNotice>{children}</LegacyDraftNotice>
      ) : (
        children
      )}
      {open && (
        <AccountDialog
          user={account.user}
          providers={account.providers}
          onChange={changeSession}
          onClose={() => setOpen(false)}
        />
      )}
    </AccountContext.Provider>
  );
}

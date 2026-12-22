import { readWithRetry } from "./read-retry";
import { researchFetch } from "./session-fetch";

export type User = {
  username: string;
  admin: boolean;
  sessionTag: string;
  configured: boolean;
  legacy: boolean;
  provider: string;
  model: string;
};

export type Account = {
  user: User | null;
  maxPdfMB: number;
  registrationOpen: boolean;
  adminReady: boolean;
  openTest: boolean;
  providers: { id: string; label: string; model: string }[];
};

export async function resetPassword(
  username: string,
  password: string,
  code: string,
) {
  const response = await fetch("/api/research/account", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reset", username, password, code }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true) {
    throw new Error(
      typeof result?.error === "string"
        ? result.error
        : "重置失败，请检查重置码。",
    );
  }
}

export async function requestAccount(
  method: "GET" | "POST" | "PUT" | "DELETE",
  body?: Record<string, string | boolean>,
  signal?: AbortSignal,
): Promise<Account> {
  const request =
    method === "GET" || body?.action === "register" || body?.action === "login"
      ? fetch
      : researchFetch;
  const response = await readWithRetry(request, "/api/research/account", {
    method,
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      typeof result?.error === "string" ? result.error : "请求失败，请重试。",
    );
  }
  if (
    !Array.isArray(result?.providers) ||
    (result.user !== null && !/^[a-f0-9]{24}$/.test(result.user?.sessionTag))
  ) {
    throw new Error("无法确认登录状态，请刷新页面。");
  }
  return result;
}

export const SESSION_KEY = "jiaoyan:account-session:v1";

// Purge only workspace data. Leave unrelated site storage and appearance settings alone.
const drafts = [
  "jiaoyan:note-draft:",
  "jiaoyan:question-draft:",
  "jiaoyan:review-response:",
];
const archived = "jiaoyan:legacy-drafts:v1:";
const workspacePrefixes = [
  ...drafts,
  "jiaoyan:note-editor-tab:",
  "jiaoyan:graph-layout:",
  "jiaoyan:research-project:",
  "jiaoyan:last-comparison:",
  "jiaoyan:paper-library-change:",
  "research:",
];

function keys(storage: Storage) {
  return Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "");
}

export function legacyDrafts(storage: Storage): [string, string][] {
  return keys(storage)
    .filter((key) => key.startsWith(archived))
    .map<[string, string]>((key) => [
      key.slice(archived.length),
      storage.getItem(key) ?? "",
    ])
    .filter(([key]) => drafts.some((prefix) => key.startsWith(prefix)));
}

export function restoreLegacyDrafts(storage: Storage) {
  let conflicts = 0;
  for (const [key, value] of legacyDrafts(storage)) {
    const current = storage.getItem(key);
    if (current === null) storage.setItem(key, value);
    else if (current !== value) conflicts++;
  }
  return conflicts;
}

export function removeLegacyDrafts(storage: Storage) {
  for (const [key] of legacyDrafts(storage)) {
    storage.removeItem(archived + key);
  }
}

// The tag is a public random session identifier, never a credential.
export function syncStorage(storage: Storage, tag: string) {
  const previous = storage.getItem(SESSION_KEY);
  if (tag && previous === tag) return;
  for (const key of keys(storage)) {
    if (!workspacePrefixes.some((prefix) => key.startsWith(prefix))) continue;
    if (previous === null && drafts.some((prefix) => key.startsWith(prefix))) {
      // Quarantine unowned drafts before the first login. A failed copy
      // must not erase the original, or let a new account load it.
      const value = storage.getItem(key);
      if (value !== null) storage.setItem(archived + key, value);
    }
    storage.removeItem(key);
  }
  // An empty tag marks a clean logout, distinct from a pre-account browser.
  storage.setItem(SESSION_KEY, tag);
}

export function syncSession(tag: string) {
  try {
    syncStorage(window.localStorage, tag);
  } catch (reason) {
    if (!(reason instanceof DOMException && reason.name === "SecurityError"))
      return false;
  }
  try {
    syncStorage(window.sessionStorage, tag);
  } catch {
    // Private tabs may deny session storage separately.
  }
  return true;
}

export function announceSession(tag: string, changed = false) {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(SESSION_KEY);
    channel.postMessage({ tag, changed });
    channel.close();
  } catch {
    // Focus refresh and storage events still work.
  }
}

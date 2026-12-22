export const RECHECK_SESSION = "jiaoyan:recheck-session";

// Pin requests to the session which mounted this document, including requests
// made by an older tab after the browser's shared cookies have changed.
let pageTag = "";

export function bindWorkspaceSession(tag: string) {
  pageTag = tag;
}

// PDF.js issues subsequent range requests outside researchFetch.
export function workspaceSessionTag() {
  return pageTag;
}

export async function researchFetch(url: string, init?: RequestInit) {
  if (!pageTag || typeof window === "undefined") return fetch(url, init);
  const target = new URL(url, window.location.href);
  if (
    target.origin !== window.location.origin ||
    !/^\/api\/research(?:\/|$)/.test(target.pathname)
  ) {
    return fetch(url, init);
  }
  const headers = new Headers(init?.headers);
  headers.set("X-Session-Tag", pageTag);
  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    window.dispatchEvent(new Event(RECHECK_SESSION));
  }
  return response;
}

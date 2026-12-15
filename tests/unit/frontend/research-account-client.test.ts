import { afterEach, describe, expect, it, vi } from "vitest";
import {
  legacyDrafts,
  removeLegacyDrafts,
  requestAccount,
  restoreLegacyDrafts,
  SESSION_KEY,
  syncStorage,
} from "@/components/research/account/account";
import {
  bindWorkspaceSession,
  RECHECK_SESSION,
  researchFetch,
} from "@/components/research/account/session-fetch";

const tag = "a".repeat(24);
const note = "jiaoyan:note-draft:v1:paper:note";
const question = "jiaoyan:question-draft:v1:paper";
const review = "jiaoyan:review-response:v1:deck:q";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i) => Array.from(data.keys())[i] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
    clear: () => data.clear(),
  };
}

afterEach(() => {
  bindWorkspaceSession("");
  vi.unstubAllGlobals();
});

describe("browser account changes", () => {
  it("quarantines pre-account drafts and restores only non-conflicting entries", () => {
    const storage = memoryStorage();
    for (const key of [note, question, review])
      storage.setItem(key, "old-" + key);
    syncStorage(storage, "");
    syncStorage(storage, tag);
    for (const key of [note, question, review])
      expect(storage.getItem(key)).toBeNull();
    expect(legacyDrafts(storage)).toHaveLength(3);
    storage.setItem(note, "new");
    expect(restoreLegacyDrafts(storage)).toBe(1);
    expect(storage.getItem(note)).toBe("new");
    expect(storage.getItem(question)).toBe("old-" + question);
    expect(storage.getItem(review)).toBe("old-" + review);
    removeLegacyDrafts(storage);
    expect(legacyDrafts(storage)).toEqual([]);
    expect(storage.getItem(note)).toBe("new");
  });

  it("leaves the original in place when a legacy copy fails", () => {
    const storage = memoryStorage();
    storage.setItem(note, "original");
    storage.setItem = () => {
      throw new Error("quota");
    };
    expect(() => syncStorage(storage, "")).toThrow("quota");
    expect(storage.getItem(note)).toBe("original");
  });

  it("retains a refresh's drafts, clears personal caches on logout and keeps appearance preferences", () => {
    const storage = memoryStorage();
    syncStorage(storage, tag);
    const sensitive = [
      note,
      question,
      review,
      "research:paper",
      "jiaoyan:research-project:v1",
    ];
    for (const key of sensitive) storage.setItem(key, "personal");
    storage.setItem("jiaoyan:reader-layout:v1", "layout");
    storage.setItem("unrelated", "unchanged");
    syncStorage(storage, tag);
    expect(storage.getItem(note)).toBe("personal");
    syncStorage(storage, "");
    syncStorage(storage, "b".repeat(24));
    expect(storage.getItem(SESSION_KEY)).toBe("b".repeat(24));
    for (const key of sensitive) expect(storage.getItem(key)).toBeNull();
    expect(legacyDrafts(storage)).toEqual([]);
    expect(storage.getItem("jiaoyan:reader-layout:v1")).toBe("layout");
    expect(storage.getItem("unrelated")).toBe("unchanged");
  });

  it("pins authenticated requests to the page and asks for a recheck on 401", async () => {
    const page = Object.assign(new EventTarget(), {
      location: new URL("https://group.test/workspace"),
    });
    const recheck = vi.fn();
    page.addEventListener(RECHECK_SESSION, recheck);
    vi.stubGlobal("window", page);
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", send);
    bindWorkspaceSession(tag);
    const init = { method: "PATCH", headers: { "If-Match": "snapshot" } };
    await researchFetch("/api/research/papers/example", init);
    const headers = new Headers(send.mock.calls[0][1]?.headers);
    expect(headers.get("X-Session-Tag")).toBe(tag);
    expect(headers.get("If-Match")).toBe("snapshot");
    expect(recheck).toHaveBeenCalledOnce();
    await researchFetch("https://another.test/api/research", init);
    expect(send.mock.calls[1][1]).toBe(init);
    expect(recheck).toHaveBeenCalledOnce();
  });

  it("checks the account without an old tag but requires it to remove a key or log out", async () => {
    vi.stubGlobal("window", {
      location: new URL("https://group.test/workspace"),
    });
    const send = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json({ providers: [], user: null }),
      );
    vi.stubGlobal("fetch", send);
    bindWorkspaceSession(tag);
    await requestAccount("GET");
    await requestAccount("DELETE");
    await requestAccount("POST", { action: "logout" });
    expect(
      send.mock.calls.map(([, init]) =>
        new Headers(init?.headers).get("X-Session-Tag"),
      ),
    ).toEqual([null, tag, tag]);
  });
});

import type { ResearchRun } from "@/lib/research/types";
import { researchFetch } from "../account/session-fetch";
import { isRunActive } from "../api";

type Snapshot = { run: ResearchRun; tag: string | null };
type Progress =
  | { run: ResearchRun }
  | { id: string; base: string; append: string; updatedAt: string };

async function readProgress(
  id: string,
  previous: Snapshot | undefined,
  signal: AbortSignal,
): Promise<Snapshot | null> {
  const response = await researchFetch(
    "/api/research/runs/" + id + "?progress=1",
    {
      method: "GET",
      signal,
      headers: previous?.tag ? { "If-None-Match": previous.tag } : {},
      cache: "no-store",
      credentials: "same-origin",
    },
  );
  if ([401, 403, 404, 410].includes(response.status)) return null;
  if (response.status === 304 && previous?.tag) return previous;
  if (!response.ok) throw new Error("无法获取分析进度");
  const body: Progress = await response.json();
  const tag = response.headers.get("ETag");
  if ("run" in body) {
    if (body.run.id === id && typeof body.run.answer === "string")
      return { run: body.run, tag };
  } else if (
    previous?.tag &&
    previous.tag === body.base &&
    body.id === id &&
    typeof body.append === "string" &&
    typeof body.updatedAt === "string"
  ) {
    return {
      run: {
        ...previous.run,
        answer: previous.run.answer + body.append,
        updatedAt: body.updatedAt,
      },
      tag,
    };
  }
  throw new Error("分析进度需要重新同步");
}

// Only retry reads of an accepted task. Never repeat a model request, tool
// decision, or cancellation. The last delivered snapshot lives in this tab
// for the lifetime of this watcher, never in storage or a shared response cache.
export function watchRun(
  id: string,
  receive: (run: ResearchRun) => void,
  warn: (message: string) => void,
  unavailable?: () => void,
) {
  let snapshot: Snapshot | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let pending: AbortController | undefined;
  let stopped = false;
  let failures = 0;
  let idle = 0;

  function schedule(delay: number) {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(() => void poll(), delay);
  }
  function resume() {
    if (!document.hidden && !pending) schedule(0);
  }
  function stop() {
    stopped = true;
    clearTimeout(timer);
    pending?.abort();
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("online", resume);
  }

  async function poll() {
    if (stopped || pending) return;
    const controller = new AbortController();
    pending = controller;
    const deadline = setTimeout(() => controller.abort(), 18000);
    let next: Snapshot | null;
    try {
      next = await readProgress(id, snapshot, controller.signal);
    } catch {
      if (stopped) return;
      // A truncated or invalid delta gets a full snapshot on the next read.
      snapshot = undefined;
      warn("连接暂时中断，正在恢复分析进度，请勿重复提交。");
      schedule(Math.min(12000, 1500 * 2 ** failures++));
      return;
    } finally {
      clearTimeout(deadline);
      pending = undefined;
    }
    if (stopped) return;
    if (!next) {
      warn("当前任务已不可访问，请刷新工作区。");
      stop();
      unavailable?.();
      return;
    }
    if (failures) warn("");
    failures = 0;
    if (next === snapshot) idle = Math.min(idle + 1, 3);
    else {
      idle = 0;
      snapshot = next;
      receive(next.run);
    }
    if (!isRunActive(next.run)) stop();
    else schedule(document.hidden ? 5000 : [650, 1100, 1800, 2600][idle]);
  }

  window.addEventListener("online", resume);
  document.addEventListener("visibilitychange", resume);
  schedule(250);
  return stop;
}

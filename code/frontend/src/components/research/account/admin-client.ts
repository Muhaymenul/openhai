import { researchFetch } from "./session-fetch";

export type Member = {
  id: string;
  username: string;
  admin: boolean;
  disabled: boolean;
  created: string;
  lastLogin: string | null;
  active: boolean;
  bytes: number;
  papers: number;
};

export type Limits = {
  registrationOpen: boolean;
  maxUsers: number;
  quotaMB: number;
  maxPdfMB: number;
};

export type Dashboard = {
  users: Member[];
  settings: Limits;
  metrics: {
    cpuPercent: number | null;
    memoryUsed: number | null;
    memoryTotal: number | null;
    diskUsed: number | null;
    diskTotal: number | null;
  };
  events: { at: string; action: string; target: string }[];
  backup: {
    status:
      "idle" | "pending" | "running" | "success" | "failed" | "unavailable";
    at: string | null;
  };
};

type Command =
  | ({ action: "settings" } & Limits)
  | { action: "disable" | "enable" | "reset"; id: string }
  | { action: "backup" };

async function request(body?: Command, signal?: AbortSignal) {
  const response = await researchFetch("/api/research/admin", {
    method: body ? "POST" : "GET",
    cache: "no-store",
    credentials: "same-origin",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(
      typeof data?.error === "string"
        ? data.error
        : "管理服务暂时不可用，请稍后刷新。",
    );
  }
  return data;
}

export async function getDashboard(signal: AbortSignal): Promise<Dashboard> {
  const data = await request(undefined, signal);
  if (
    !Array.isArray(data.users) ||
    !Array.isArray(data.events) ||
    !data.settings ||
    !data.metrics ||
    !data.backup
  ) {
    throw new Error("无法读取管理数据，请刷新重试。");
  }
  return data;
}

export async function executeAdmin(
  command: Command,
): Promise<{ ok: true; code?: string }> {
  const data = await request(command);
  if (
    data.ok !== true ||
    (command.action === "reset" && typeof data.code !== "string")
  ) {
    throw new Error("无法确认操作结果，请先刷新查看。");
  }
  return data;
}

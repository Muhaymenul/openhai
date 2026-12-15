import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";

export type ModelConfig = { apiKey: string; model: string; baseUrl: string };
type ActiveAccount = { id: string; model: ModelConfig | null };
const context = new AsyncLocalStorage<ActiveAccount>();
export const PROBE = "0".repeat(32);

export function runAs<T>(account: ActiveAccount, operation: () => T): T {
  if (account.id !== "legacy" && !/^[a-f0-9]{32}$/.test(account.id))
    throw new Error("个人工作区编号无效");
  return context.run(account, operation);
}

export function accountScope() {
  const account = context.getStore();
  if (
    !account &&
    process.env.NODE_ENV === "production" &&
    process.env.RESEARCH_LOCAL_MODE === "1"
  )
    throw new Error("需要先登录个人工作区");
  return account;
}

export function scopedPath(base: string): string {
  const id = context.getStore()?.id;
  return id && id !== "legacy" ? path.join(base, "accounts", id) : base;
}

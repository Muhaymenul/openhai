import { replaceSensitive } from "../research/question-policy";
import net from "node:net";
import { randomUUID } from "node:crypto";
import { accountScope } from "../research/account/scope";

export class ResearchGuardError extends Error {
  constructor() {
    super(
      "已拦截超出权限或包含敏感信息的请求。请移除个人信息，改问已选论文中的内容。",
    );
  }
}

export function paperflowRpc<T>(
  method: string,
  params: Record<string, unknown> = {},
  options: { timeoutMs?: number } = {},
): Promise<T> {
  const host = process.env.PAPERFLOW_HOST || "127.0.0.1";
  const port = Number(process.env.PAPERFLOW_PORT || 17437);
  const token = process.env.RESEARCH_RPC_TOKEN;
  const account = accountScope();
  if (!token && !["localhost", "127.0.0.1", "::1"].includes(host)) {
    return Promise.reject(new Error("研究服务尚未配置内部认证。"));
  }
  return new Promise((resolve, reject) => {
    const id = randomUUID();
    const socket = net.createConnection({ host, port });
    socket.setEncoding("utf8");
    let buffer = "";
    let settled = false;
    const finish = (error?: Error, value?: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      socket.destroy();
      if (error) reject(error);
      else resolve(value as T);
    };
    const deadline = setTimeout(
      () => finish(new Error("分析服务响应超时，请稍后重试。")),
      options.timeoutMs ?? 20_000,
    );
    socket.on("connect", () =>
      socket.write(
        JSON.stringify({
          id,
          method,
          params,
          token,
          ...(account && { _account: account.id, _model: account.model }),
        }) + "\n",
      ),
    );
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      if (buffer.length > 16 * 1024 * 1024)
        return finish(new Error("PaperFlow 响应过大。"));
      let end: number;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        if (!line.trim()) continue;
        try {
          const message = JSON.parse(line) as {
            id?: string;
            result?: T;
            error?: { message?: string; code?: string };
          };
          if (message.id !== id) continue;
          if (message.error) {
            if (message.error.code === "guardrail_blocked")
              return finish(new ResearchGuardError());
            const raw = message.error.message || "PaperFlow 请求失败";
            const detail = account?.model
              ? raw.replaceAll(account.model.apiKey, "[已隐藏]")
              : raw;
            const safe = token ? detail.replaceAll(token, "[已隐藏]") : detail;
            return finish(
              new Error(
                (replaceSensitive(safe) ?? safe).replace(
                  /sk-[A-Za-z0-9_-]+/g,
                  "[已隐藏]",
                ),
              ),
            );
          }
          return finish(undefined, message.result);
        } catch {
          return finish(new Error("PaperFlow 返回了无效协议数据。"));
        }
      }
    });
    socket.on("error", () =>
      finish(new Error("分析服务未连接，请联系管理员。")),
    );
    socket.on("close", () => {
      if (!settled) finish(new Error("PaperFlow 连接提前关闭。"));
    });
  });
}

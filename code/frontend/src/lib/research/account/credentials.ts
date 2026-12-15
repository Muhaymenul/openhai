import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import type { ModelConfig } from "./scope";

export const providers = [
  {
    id: "ecnu",
    label: "华东师范大学 · ChatECNU",
    model: "ecnu-plus",
    baseUrl: "https://chat.ecnu.edu.cn/open/api/v1",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    model: "deepseek-chat",
    baseUrl: "https://api.deepseek.com/v1",
  },
  {
    id: "openai",
    label: "OpenAI",
    model: "gpt-4.1-mini",
    baseUrl: "https://api.openai.com/v1",
  },
];
export const hash = (text: string) =>
  createHash("sha256").update(text).digest("hex");
export function equal(a: string, b: string) {
  return timingSafeEqual(
    Buffer.from(hash(a), "hex"),
    Buffer.from(hash(b), "hex"),
  );
}
function secret() {
  const value = process.env.RESEARCH_RPC_TOKEN;
  if (!value || !/^[0-9a-f]{64}$/.test(value))
    throw new Error("服务尚未初始化");
  return value;
}
export function ownerCode() {
  return createHmac("sha256", secret()).update("openhai/owner/1").digest("hex");
}
function encryptionKey() {
  const database = process.env.RESEARCH_DATABASE_PASSWORD;
  if (!database) throw new Error("工作区未配置");
  return createHmac("sha256", secret())
    .update("openhai/model/1:" + database)
    .digest();
}

export function encryptKey(
  account: string,
  provider: string,
  model: string,
  key: string,
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(JSON.stringify([account, provider, model])));
  const bytes = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString("base64url");
}
export function readModel(
  id: string,
  provider: string,
  model: string,
  encoded: string,
): ModelConfig | null {
  if (!encoded) return null;
  const target = providers.find((p) => p.id === provider);
  if (!target) throw new Error("模型服务不可用");
  const bytes = Buffer.from(encoded, "base64url");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    bytes.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(JSON.stringify([id, provider, model])));
  decipher.setAuthTag(bytes.subarray(12, 28));
  const key = Buffer.concat([
    decipher.update(bytes.subarray(28)),
    decipher.final(),
  ]).toString("utf8");
  return { baseUrl: target.baseUrl, apiKey: key, model };
}

export async function passwordDigest(
  password: string,
  salt = randomBytes(16).toString("hex"),
) {
  const key = await new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      32,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, output) => (error ? reject(error) : resolve(output)),
    ),
  );
  return salt + "." + key.toString("hex");
}

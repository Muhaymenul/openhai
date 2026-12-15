import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const postgresIntegration = process.env.RESEARCH_POSTGRES_TEST === "1";
// Unit tests always use temporary local data, even if a shell inherited live credentials.
if (!postgresIntegration) {
  delete process.env.RESEARCH_DATABASE_HOST;
  delete process.env.RESEARCH_DATABASE_URL;
} else if (
  !/^qa_pg_[a-z0-9_]+$/.test(process.env.RESEARCH_DATABASE_SCHEMA || "")
) {
  throw new Error("PostgreSQL 集成测试需要独立的 qa_pg_ 数据库命名空间");
}

export default defineConfig({
  test: {
    environment: "node",
    dir: path.resolve(
      projectRoot,
      "../../tests",
      postgresIntegration ? "integration/frontend" : "unit/frontend",
    ),
    include: ["**/*.test.ts"],
    testTimeout: 20_000,
    hookTimeout: 30_000,
    maxWorkers: 4,
  },
  resolve: {
    alias: {
      "@": path.resolve(projectRoot, "src"),
    },
  },
});

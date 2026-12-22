import fs from "node:fs/promises";
import path from "node:path";
import { getResearchProvider } from "../../agent/registry";
import { withPaperLifecycle } from "../paper-lifecycle";
import { getResearchHistory } from "../paperflow-client";
import { deletePostgresRuns } from "../postgres/runs";
import { purgeMarker, withResearchRunFiles } from "../purge-markers";
import {
  atomicWrite,
  getResearchDataDir,
  paperById,
  ResearchError,
} from "../store";

// No caller-supplied session, account, file path or list of IDs is trusted.
// Use the same account scope and admission lock as starting a new discussion.
export function deleteReaderHistory(paperId: string, runId?: string) {
  return withPaperLifecycle(async () => {
    await paperById(paperId);
    const history = (await getResearchHistory(paperId)).filter(
      (run) =>
        run.paperId === paperId &&
        run.mode !== "graph" &&
        !run.question.startsWith("[文献对照]"),
    );
    const targets = history.filter(
      (run) => runId === undefined || run.id === runId,
    );
    if (runId && !targets.length)
      throw new ResearchError("未找到本篇论文的这条讨论，请刷新。", 404);
    if (!targets.length) return { deletedIds: [] };
    if (history.some((run) => ["queued", "running"].includes(run.status))) {
      throw new ResearchError(
        "请先停止正在进行的回答，或等回答完成后再删除。",
        409,
      );
    }
    const deletedIds = targets.map((run) => run.id);
    const markers = deletedIds.map((id) => purgeMarker("runs", id));
    return withResearchRunFiles(async () => {
      const response = await getResearchProvider()
        .deleteDiscussions({
          document_id: paperId,
          run_ids: deletedIds,
        })
        .catch(() => null);
      if (
        !response?.ok ||
        !Array.isArray(response.run_ids) ||
        response.run_ids.length !== deletedIds.length ||
        [...response.run_ids].sort().join(",") !==
          [...deletedIds].sort().join(",")
      ) {
        throw new ResearchError("未能确认对话删除结果，请刷新后重试。", 503);
      }
      // Remove both storage formats if present, then prevent a late poll
      // from writing a deleted answer back after the lease is released.
      for (const id of deletedIds)
        await fs.rm(path.join(getResearchDataDir(), "runs", id + ".json"), {
          force: true,
        });
      await deletePostgresRuns(deletedIds);
      for (const marker of markers) atomicWrite(marker, "\n");
      return { deletedIds };
    });
  });
}

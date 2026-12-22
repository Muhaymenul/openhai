import { createHash } from "node:crypto";
import type { ResearchRun } from "./types";

// A validator covers the answer prefix AND all user-visible state. A changed
// approval, a rewritten answer or a different run always gets a full snapshot.
// updatedAt also advances on internal tool events that do not change the UI.
function progressTag(run: ResearchRun, length = run.answer.length) {
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        ...run,
        updatedAt: undefined,
        answer: run.answer.slice(0, length),
      }),
    )
    .digest("hex");
  return 'W/"run-v1-' + length + "-" + digest + '"';
}

export function runProgressResponse(run: ResearchRun, previous: string | null) {
  const headers = {
    "Cache-Control": "private, no-store",
    ETag: progressTag(run),
  };
  // Terminal responses are self-contained even after an interrupted transfer.
  if (previous && (run.status === "running" || run.status === "queued")) {
    if (previous === headers.ETag)
      return new Response(null, { status: 304, headers });
    const match = /^W\/"run-v1-(\d{1,9})-[0-9a-f]{64}"$/.exec(previous);
    const offset = match ? Number(match[1]) : -1;
    if (
      offset >= 0 &&
      offset < run.answer.length &&
      previous === progressTag(run, offset)
    ) {
      return Response.json(
        {
          id: run.id,
          base: previous,
          append: run.answer.slice(offset),
          updatedAt: run.updatedAt,
        },
        { headers },
      );
    }
  }
  return Response.json({ run }, { headers });
}

import { replaceSensitive } from "@/lib/research/question-policy";
import { z } from "zod";
import { withAccount } from "@/lib/research/account/session";
import { readResearchJson } from "@/lib/research/request-body";
import { idSchema } from "@/lib/research/schemas";
import {
  activeWorkspace,
  paperPages,
  ResearchError,
} from "@/lib/research/store";
import { synthesize, MAX_STUDIES } from "@/lib/research/synthesis/search";
import { preselect } from "@/lib/research/synthesis/prefilter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z
  .object({
    query: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .regex(/[\p{L}\p{N}]/u),
    paperIds: z.array(idSchema).min(1).max(MAX_STUDIES).optional(),
  })
  .strict();

function reply(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  return withAccount(request, async () => {
    try {
      const input = requestSchema.safeParse(
        await readResearchJson(request, 12 * 1024),
      );
      if (!input.success)
        return reply({ error: "请填写 1–160 字的问题并检查选中的文献。" }, 400);
      const { query, paperIds } = input.data;
      // Local topical search is not a model request. Only guard private values.
      if (replaceSensitive(query))
        return reply(
          { error: "检索词可能含个人信息或密钥，请去掉后再检索。" },
          422,
        );
      const requested = paperIds && new Set(paperIds);
      const papers = (await activeWorkspace()).papers.filter(
        (paper) => !paper.trashedAt && (!requested || requested.has(paper.id)),
      );
      if (requested && papers.length !== requested.size)
        return reply({ error: "选择的文献已不可用，请刷新后再试。" }, 404);
      const priority = requested ? undefined : await preselect(query, papers);
      return reply(synthesize(query, papers, paperPages, priority));
    } catch (error) {
      const status = error instanceof ResearchError ? error.status : 500;
      return reply(
        {
          error:
            status < 500
              ? "请求数据有误或过大，请精简后重试。"
              : "暂时无法检索文献，请稍后重试。",
        },
        status,
      );
    }
  });
}

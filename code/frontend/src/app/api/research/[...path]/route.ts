import { withAccount } from "@/lib/research/account/session";
import { handleResearchRequest } from "@/lib/research/api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path: string[] }> };
async function handle(request: Request, context: Context) {
  return withAccount(request, async () =>
    handleResearchRequest(request, (await context.params).path),
  );
}
export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;

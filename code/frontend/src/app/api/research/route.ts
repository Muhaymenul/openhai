import { withAccount } from "@/lib/research/account/session";
import { handleResearchRequest } from "@/lib/research/api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) {
  return withAccount(request, async () => handleResearchRequest(request));
}

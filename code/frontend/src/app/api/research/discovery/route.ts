import { withAccount } from "@/lib/research/account/session";
import { handleDiscoveryRequest } from "@/lib/research/discovery/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

export function GET(request: Request) {
  return withAccount(request, async () => handleDiscoveryRequest(request));
}
export function POST(request: Request) {
  return withAccount(request, async () => handleDiscoveryRequest(request));
}

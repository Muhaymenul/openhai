"use client";

import dynamic from "next/dynamic";
import { AccountGate } from "@/components/research/account/AccountGate";

// AccountGate only mounts its children after the session has been checked.
// Keep the PDF, graph and editor bundles off the signed-out critical path.
const ResearchWorkspace = dynamic(
  () =>
    import("@/components/research/ResearchWorkspace").then(
      (m) => m.ResearchWorkspace,
    ),
  { ssr: false, loading: () => <main role="status">正在载入工作区…</main> },
);

export default function WorkspacePage() {
  return (
    <AccountGate>
      <ResearchWorkspace />
    </AccountGate>
  );
}

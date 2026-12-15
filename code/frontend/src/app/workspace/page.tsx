import { ResearchWorkspace } from "@/components/research/ResearchWorkspace";
import { AccountGate } from "@/components/research/account/AccountGate";

export default function WorkspacePage() {
  return (
    <AccountGate>
      <ResearchWorkspace />
    </AccountGate>
  );
}

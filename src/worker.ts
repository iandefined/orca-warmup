import { createReadiness } from "@/features/readiness";
import { type OrcaWorkerApi, createOrcaReadinessHost } from "@/platform/orca/worker";
import { checkClaudeReadiness } from "@/providers/claude";
import { checkCodexReadiness } from "@/providers/codex";

let shutdown: (() => Promise<void>) | undefined;

export default function activate(orca: OrcaWorkerApi): void {
  const { host, attach } = createOrcaReadinessHost(orca);
  const readiness = createReadiness(host, { codex: checkCodexReadiness, claude: checkClaudeReadiness });
  const detach = attach(readiness);

  shutdown = async () => {
    const closed = readiness.close();
    detach();
    await closed;
  };
}

export async function deactivate(): Promise<void> {
  await shutdown?.();
  shutdown = undefined;
}

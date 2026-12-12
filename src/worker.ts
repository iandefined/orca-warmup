import { createReadiness, defaultProfiles } from "@/features/readiness";
import { createProviderPoller } from "@/features/scheduling";
import { type OrcaWorkerApi, createOrcaReadinessHost } from "@/platform/orca/worker";
import { canAccessClaude, checkClaudeReadiness } from "@/providers/claude";
import { checkCodexReadiness } from "@/providers/codex";

let shutdown: (() => Promise<void>) | undefined;

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  const { host, attach, readInterval, readEnabled, logPolling, logProviderSettings, resetStatusBar } =
    createOrcaReadinessHost(orca);
  const enabled = await readEnabled(AbortSignal.timeout(3000)).catch(() => {
    logProviderSettings();
    return { codex: false, claude: false };
  });
  const profiles = defaultProfiles();
  const readiness = createReadiness(
    host,
    { codex: checkCodexReadiness, claude: checkClaudeReadiness },
    profiles,
    enabled
  );
  const poller = createProviderPoller({
    readInterval,
    log: logPolling,
    check(signal) {
      return readiness.checkBoth(signal, "automatic");
    }
  });
  const detach = attach(
    readiness,
    () => poller.reload(),
    (signal) => canAccessClaude(profiles.claude, signal)
  );

  shutdown = async () => {
    detach();
    await Promise.all([readiness.close(), poller.close()]);
    await resetStatusBar();
  };
}

export async function deactivate(): Promise<void> {
  await shutdown?.();
  shutdown = undefined;
}

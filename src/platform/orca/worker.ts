import type { OrcaWorkerApi } from "orca/worker";

import { type ReadinessSnapshot, isCheckInput } from "@/contracts/readiness";
import type { Readiness, ReadinessHost } from "@/features/readiness";
import { type ProviderId, providerIds } from "@/providers/types";

export type { OrcaWorkerApi };

const bindingKey = "codex.binding.v1";
const attentionStatuses = [
  "cli-missing",
  "cli-unsupported",
  "profile-unavailable",
  "signed-out",
  "profile-changed",
  "unavailable"
];

function setting(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function updateStatusBar(orca: OrcaWorkerApi, snapshot: ReadinessSnapshot, signal: AbortSignal): void {
  const statuses = providerIds.map((id) => snapshot.providers[id].status);
  const attention = statuses.some((status) => attentionStatuses.includes(status));
  const text = statuses.includes("checking")
    ? "Warmup: Checking"
    : attention
      ? "Warmup: Attention"
      : statuses.includes("ready") || statuses.includes("signed-in-unverified")
        ? "Warmup: Checked"
        : "Warmup";
  void orca.host
    .call("statusBar.update", { id: "readiness", text, tone: attention ? "warning" : "neutral" }, { signal })
    .catch(() => {
      if (!signal.aborted) {
        orca.log(JSON.stringify({ event: "status_bar.update", level: "warn", outcome: "unavailable" }));
      }
    });
}

export function createOrcaReadinessHost(orca: OrcaWorkerApi) {
  const host: ReadinessHost = {
    async readProfiles(signal) {
      const { settings } = await orca.host.call("settings.get", {}, { signal });
      const readProfile = (provider: ProviderId) => ({
        directory: setting(settings[`${provider}Profile`]),
        executable: setting(settings[`${provider}Executable`])
      });
      return { codex: readProfile("codex"), claude: readProfile("claude") };
    },
    publish(snapshot, signal) {
      orca.panels.post("warmup.changed", snapshot);
      updateStatusBar(orca, snapshot, signal);
    },
    log(event) {
      orca.log(JSON.stringify(event));
    },
    codexBinding: {
      async read(signal) {
        const { value } = await orca.host.call("storage.get", { key: bindingKey }, { signal });
        return value;
      },
      async write(value, signal) {
        await orca.host.call("storage.set", { key: bindingKey, value }, { signal });
      }
    }
  };

  function attach(readiness: Readiness): () => void {
    const settingsListener = orca.settings.onDidChange(({ key }) => {
      const provider = providerIds.find((id) => key === `${id}Profile` || key === `${id}Executable`);
      if (provider) {
        readiness.profileChanged(provider);
      }
    });
    const readHandler = orca.panels.handle("warmup.state", () => readiness.read());
    const checkHandler = orca.panels.handle("warmup.check", (input, { signal }) => {
      if (!isCheckInput(input)) {
        throw Object.assign(new Error("Select a supported provider."), { code: "invalid_params" });
      }
      return readiness.check(input, signal);
    });
    const checkCommand = orca.commands.register("warmup.check", async (_args, { signal }) => {
      return (await readiness.checkConfigured(signal))
        ? "Readiness checks finished. Open Warmup for the results."
        : "Set a profile directory in Settings → Plugins → Warmup.";
    });
    return () => {
      settingsListener.dispose();
      readHandler.dispose();
      checkHandler.dispose();
      checkCommand.dispose();
    };
  }

  return { host, attach };
}

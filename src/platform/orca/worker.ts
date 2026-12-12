import type { OrcaWorkerApi } from "orca/worker";

import { intervalSetting, providerSettings } from "@/constants/preferences";
import type { Readiness, ReadinessHost } from "@/features/readiness";

import { openAgents } from "./open-agents";
import { providerPreferenceSchema, readProviderPreferences } from "./preferences";
import { agentsTooltip, formatAgents, formatWarmupStatus } from "./status-bar";

export type { OrcaWorkerApi };

const bindingKey = "codex.binding.v1";

export function createOrcaReadinessHost(orca: OrcaWorkerApi) {
  const host: ReadinessHost = {
    publish(state, signal) {
      const view = formatAgents(state);
      orca.panels.post("warmup.agentsChanged", view);
      void orca.host
        .call("statusBar.update", { id: "readiness", ...formatWarmupStatus(view) }, { signal })
        .catch(() => {
          if (!signal.aborted) {
            orca.log(JSON.stringify({ event: "status_bar.update", level: "warn", outcome: "unavailable" }));
          }
        });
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

  async function readInterval(signal: AbortSignal): Promise<unknown> {
    const { settings } = await orca.host.call("settings.get", {}, { signal });
    return settings[intervalSetting];
  }

  async function readEnabled(signal: AbortSignal) {
    const { settings } = await orca.host.call("settings.get", {}, { signal });
    return readProviderPreferences(settings);
  }

  function logProviderSettings(): void {
    orca.log(JSON.stringify({ event: "providers.settings", level: "warn", outcome: "unavailable" }));
  }

  function logPolling(reason: "settings" | "check"): void {
    orca.log(JSON.stringify({ event: "warmup.poll", level: "warn", outcome: "unavailable", reason }));
  }

  async function resetStatusBar(): Promise<void> {
    const signal = AbortSignal.timeout(250);
    await orca.host
      .call(
        "statusBar.update",
        { id: "readiness", text: "Warmup", tooltip: agentsTooltip, tone: "neutral" },
        { signal }
      )
      .catch(() => undefined);
  }

  function attach(
    readiness: Readiness,
    reloadInterval: () => void,
    canAccessClaude: (signal: AbortSignal) => Promise<boolean>
  ): () => void {
    let pending: AbortController | undefined;
    const lifetime = new AbortController();

    function applyProvider(provider: keyof typeof providerSettings, enabled: boolean): void {
      if (readiness.setEnabled(provider, enabled) && enabled) {
        void readiness.check({ provider }, lifetime.signal);
      }
    }

    function refreshProviders(): void {
      pending?.abort();
      const current = new AbortController();
      pending = current;
      const signal = AbortSignal.any([current.signal, lifetime.signal, AbortSignal.timeout(3000)]);
      void readEnabled(signal).then(
        (providers) => {
          if (signal.aborted) return;
          applyProvider("codex", providers.codex);
          applyProvider("claude", providers.claude);
        },
        () => {
          if (!current.signal.aborted && !lifetime.signal.aborted) logProviderSettings();
        }
      );
    }

    const settingsListener = orca.settings.onDidChange(({ key }) => {
      if (key === intervalSetting) reloadInterval();
      if (key === providerSettings.codex || key === providerSettings.claude) refreshProviders();
    });
    refreshProviders();
    const snapshot = orca.panels.handle("warmup.agents", () => formatAgents(readiness.read()));
    const claudeAccess = orca.panels.handle("warmup.claudeAccess", (_input, { signal }) =>
      canAccessClaude(AbortSignal.any([signal, lifetime.signal]))
    );
    const panelCheck = orca.panels.handle("warmup.check", async (_input, { signal }) => {
      if (!signal.aborted) await readiness.checkBoth();
      const { codex, claude } = formatAgents(readiness.read());
      return { hasVisibleProvider: codex.visible || claude.visible };
    });
    const setProvider = orca.panels.handle("warmup.setProvider", async (input, { signal }) => {
      const preference = providerPreferenceSchema.safeParse(input);
      if (!preference.success) throw Object.assign(new Error("Invalid provider setting."), { code: "invalid_params" });
      const { provider, enabled } = preference.data;
      await orca.host.call("settings.set", { key: providerSettings[provider], value: enabled }, { signal });
      pending?.abort();
      applyProvider(provider, enabled);
      refreshProviders();
      return null;
    });
    const open = orca.commands.register("warmup.open", async (_args, { signal }) => {
      if (!(await openAgents(signal)) && !signal.aborted) {
        orca.log(JSON.stringify({ event: "agents.open", level: "warn", outcome: "unavailable" }));
        throw new Error("Could not open Warmup in this Orca window.");
      }
    });
    const check = orca.commands.register("warmup.check", (_args, { signal }) => readiness.checkBoth(signal));
    const confirm = orca.commands.register("warmup.confirmCodex", async (_args, { signal }) => {
      return (await readiness.confirmCodex(signal))
        ? "Codex sign-in confirmed."
        : "Warmup could not confirm a pending Codex sign-in. Check Codex readiness again.";
    });
    return () => {
      lifetime.abort();
      settingsListener.dispose();
      snapshot.dispose();
      claudeAccess.dispose();
      panelCheck.dispose();
      setProvider.dispose();
      open.dispose();
      check.dispose();
      confirm.dispose();
    };
  }

  return { host, attach, readInterval, readEnabled, logPolling, logProviderSettings, resetStatusBar };
}

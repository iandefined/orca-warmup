import type { AgentView, AgentsView } from "@/types/agents-view";
import type { ProviderState, ReadinessState } from "@/types/readiness";

export const agentsTooltip = "Click to see provider usage and status.";

const statuses = {
  disabled: ["Disabled", "neutral"],
  "not-checked": ["Not checked", "neutral"],
  checking: ["Checking", "neutral"],
  "cli-missing": ["CLI missing", "warning"],
  "cli-unsupported": ["Update CLI", "warning"],
  "profile-unavailable": ["Profile unavailable", "warning"],
  "signed-out": ["Signed out", "warning"],
  "signed-in-unverified": ["Sign-in unverified", "neutral"],
  "profile-changed": ["Confirm sign-in", "warning"],
  ready: ["Ready", "success"],
  unavailable: ["Check unavailable", "warning"],
  canceled: ["Check canceled", "neutral"]
} as const satisfies Record<ProviderState["status"], readonly [string, AgentView["tone"]]>;

export function formatAgents(state: ReadinessState): AgentsView {
  const codexEnabled = state.codex.status !== "disabled";
  const claudeEnabled = state.claude.status !== "disabled";
  const reading = state.codex.status === "ready" ? state.codex.usage : undefined;
  const fresh = reading?.status === "fresh" ? reading : undefined;
  const bucket = fresh?.buckets.find(({ id }) => id === "codex");
  const limited = fresh?.ordinaryUsageAllowed === false || bucket?.restricted === true;
  const [codexLabel, codexTone] = limited ? (["Limited", "warning"] as const) : statuses[state.codex.status];
  const [claudeLabel, claudeTone] = statuses[state.claude.status];
  const windows = [bucket?.primary, bucket?.secondary];

  return {
    codex: {
      enabled: codexEnabled,
      visible: codexEnabled && state.codex.setup,
      label: codexLabel,
      tone: codexTone,
      fiveHour: windows.find((window) => window?.durationMinutes === 300)?.usedPercent ?? null,
      weekly: windows.find((window) => window?.durationMinutes === 10_080)?.usedPercent ?? null
    },
    claude: {
      enabled: claudeEnabled,
      visible: claudeEnabled && state.claude.setup,
      label: claudeLabel,
      tone: claudeTone,
      fiveHour: null,
      weekly: null
    }
  };
}

export function formatWarmupStatus({ codex, claude }: AgentsView) {
  const visible = (
    [
      ["Codex", codex],
      ["Claude", claude]
    ] as const
  ).filter(([, agent]) => agent.enabled && agent.visible);
  return {
    text:
      visible
        .map(([name, agent]) => `${name} ${agent.fiveHour === null ? "—" : `${Math.round(agent.fiveHour)}%`}`)
        .join(" · ") || "Warmup",
    tooltip: agentsTooltip,
    tone: visible.some(([, agent]) => agent.tone === "warning") ? ("warning" as const) : ("neutral" as const)
  };
}

import { expect, test } from "vite-plus/test";

import { formatAgents, formatWarmupStatus } from "@/platform/orca/status-bar";
import type { ReadinessState } from "@/types/readiness";
import type { UsageState } from "@/types/usage";

const checkedAt = 1_797_000_000_000;
const ready = { status: "ready", checkedAt, setup: true } as const;
const claude = { status: "not-checked", checkedAt: null, setup: false } as const;
const usage: UsageState = {
  status: "fresh",
  source: "app-server",
  observedAt: checkedAt,
  ordinaryUsageAllowed: true,
  buckets: [
    {
      id: "codex",
      name: null,
      primary: { usedPercent: 8, durationMinutes: 10_080, resetsAt: null },
      secondary: { usedPercent: 50, durationMinutes: 300, resetsAt: null },
      restricted: null
    }
  ]
};

test("separates provider state from the bottom-bar hover text", () => {
  const view = formatAgents({ codex: { ...ready, usage }, claude });
  expect(view.codex).toEqual({
    enabled: true,
    visible: true,
    label: "Ready",
    tone: "success",
    fiveHour: 50,
    weekly: 8
  });
  expect(view.claude).toMatchObject({ enabled: true, visible: false });
  expect(formatWarmupStatus(view)).toEqual({
    text: "Codex 50%",
    tooltip: "Click to see provider usage and status.",
    tone: "neutral"
  });
});

test("does not disclose stale usage or a pending confirmation token", () => {
  const stale = formatAgents({ codex: { ...ready, usage: { ...usage, status: "stale" } }, claude });
  expect(stale.codex).toMatchObject({ fiveHour: null, weekly: null });

  const changed: ReadinessState = {
    codex: { status: "profile-changed", checkedAt, confirmationToken: "private-candidate", setup: true },
    claude
  };
  expect(formatAgents(changed).codex).toEqual({
    enabled: true,
    visible: true,
    label: "Confirm sign-in",
    tone: "warning",
    fiveHour: null,
    weekly: null
  });
});

test("shows a provider restriction even when there are no quota windows", () => {
  const view = formatAgents({
    codex: { ...ready, usage: { ...usage, ordinaryUsageAllowed: false, buckets: [] } },
    claude
  });
  expect(view.codex).toMatchObject({ label: "Limited", tone: "warning" });
  expect(formatWarmupStatus(view).tone).toBe("warning");
});

test("keeps the Warmup settings entry available when no providers are shown", () => {
  const view = formatAgents({ codex: { status: "disabled", checkedAt: null, setup: true }, claude });
  expect(view.codex).toMatchObject({ enabled: false, visible: false });
  expect(formatWarmupStatus(view)).toMatchObject({ text: "Warmup", tone: "neutral" });
});

test("keeps a known provider visible while its new reading is pending", () => {
  const view = formatAgents({ codex: { status: "checking", checkedAt: null, setup: true }, claude });
  expect(view.codex).toMatchObject({ enabled: true, visible: true, label: "Checking", fiveHour: null });
});

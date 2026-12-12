import type { ProviderId } from "@/providers/types";

import type { UsageState } from "./usage";

export type ReadinessStatus =
  | "disabled"
  | "not-checked"
  | "checking"
  | "cli-missing"
  | "cli-unsupported"
  | "profile-unavailable"
  | "signed-out"
  | "signed-in-unverified"
  | "profile-changed"
  | "ready"
  | "unavailable"
  | "canceled";

export type ProviderState = (
  | { status: Exclude<ReadinessStatus, "profile-changed">; checkedAt: number | null; usage?: UsageState }
  | { status: "profile-changed"; checkedAt: number; confirmationToken: string }
) & { setup: boolean };

export type ReadinessState = Record<ProviderId, ProviderState>;
export type CheckInput = { provider: ProviderId; confirmationToken?: string };

import { type ProviderId, providerIds } from "@/providers/types";

import { isRecord } from "./json";

export { type ProviderId, providerIds };

const readinessStatuses = [
  "not-configured",
  "not-checked",
  "checking",
  "cli-missing",
  "cli-unsupported",
  "profile-unavailable",
  "signed-out",
  "signed-in-unverified",
  "profile-changed",
  "ready",
  "unavailable",
  "canceled"
] as const;

export type ReadinessStatus = (typeof readinessStatuses)[number];
export type ProviderState =
  | { status: Exclude<ReadinessStatus, "profile-changed">; checkedAt: number | null }
  | { status: "profile-changed"; checkedAt: number; confirmationToken: string };
export type ReadinessState = Record<ProviderId, ProviderState>;
export type ReadinessSnapshot = { session: string; revision: number; providers: ReadinessState };
export type CheckInput = { provider: ProviderId; confirmationToken?: string };

function isProviderState(value: unknown): value is ProviderState {
  if (!isRecord(value) || !readinessStatuses.some((status) => status === value.status)) {
    return false;
  }
  const checked = typeof value.checkedAt === "number" && Number.isFinite(value.checkedAt);
  if (value.status === "profile-changed") {
    return checked && isConfirmationToken(value.confirmationToken);
  }
  return value.checkedAt === null || checked;
}

export function isReadinessSnapshot(value: unknown): value is ReadinessSnapshot {
  return (
    isRecord(value) &&
    isConfirmationToken(value.session) &&
    typeof value.revision === "number" &&
    Number.isSafeInteger(value.revision) &&
    value.revision >= 0 &&
    isRecord(value.providers) &&
    isProviderState(value.providers.codex) &&
    isProviderState(value.providers.claude)
  );
}

export function isCheckInput(value: unknown): value is CheckInput {
  return (
    isRecord(value) &&
    providerIds.some((provider) => provider === value.provider) &&
    (value.confirmationToken === undefined ||
      (value.provider === "codex" && isConfirmationToken(value.confirmationToken)))
  );
}

function isConfirmationToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);
}

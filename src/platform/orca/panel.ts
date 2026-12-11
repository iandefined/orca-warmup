import { plugin } from "orca";

import type { CheckInput, ProviderId } from "@/contracts/readiness";

const requestTimeoutMs = 18000;

export function requestReadinessState(signal: AbortSignal): Promise<unknown> {
  return plugin.request("warmup.state", undefined, { signal, timeoutMs: requestTimeoutMs });
}

export function requestProviderCheck(
  provider: ProviderId,
  confirmationToken: string | undefined,
  signal: AbortSignal
): Promise<unknown> {
  const input: CheckInput = confirmationToken === undefined ? { provider } : { provider, confirmationToken };
  return plugin.request("warmup.check", input, { signal, timeoutMs: requestTimeoutMs });
}

export function onReadinessChanged(handler: (payload: unknown) => void) {
  return plugin.on("warmup.changed", handler);
}

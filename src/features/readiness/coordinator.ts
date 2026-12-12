import type { ProfileSettings, Provider, ProviderId } from "@/providers/types";
import type { CheckInput, ProviderState, ReadinessState, ReadinessStatus } from "@/types/readiness";
import type { UsageReading } from "@/types/usage";

import { type BindingStore, createCodexBinding } from "./codex-binding";

type Trigger = "manual" | "automatic";
type Check = {
  signal: AbortSignal;
  cancel: AbortController;
  confirmationToken?: string;
  done: Promise<ReadinessStatus | undefined>;
};
const usageFreshnessMs = 10 * 60 * 1000;

function unchecked(enabled: boolean, setup = false): ProviderState {
  return { status: enabled ? "not-checked" : "disabled", checkedAt: null, setup };
}

export type ReadinessHost = {
  publish(state: ReadinessState, signal: AbortSignal): void;
  log(event: {
    event: "readiness.check";
    level: "info" | "warn" | "error";
    outcome: ReadinessStatus;
    provider: ProviderId;
    trigger: Trigger;
    durationMs: number;
    reason?: string;
    usage?: UsageReading["status"];
    usageReason?: Extract<UsageReading, { status: "unknown" }>["reason"];
  }): void;
  codexBinding: BindingStore;
};

export type Readiness = ReturnType<typeof createReadiness>;

export function createReadiness(
  host: ReadinessHost,
  providers: Record<ProviderId, Provider>,
  profiles: Record<ProviderId, ProfileSettings>,
  enabled: Record<ProviderId, boolean> = { codex: true, claude: true }
) {
  const stop = new AbortController();
  const binding = createCodexBinding(host.codexBinding);
  const inFlight = new Map<ProviderId, Check>();
  const state: ReadinessState = {
    codex: unchecked(enabled.codex),
    claude: unchecked(enabled.claude)
  };
  let usageExpiry: ReturnType<typeof setTimeout> | undefined;

  function publish(): void {
    if (!stop.signal.aborted) host.publish({ ...state }, stop.signal);
  }

  function setProviderState(provider: ProviderId, next: ProviderState): void {
    state[provider] = next;
    if (provider !== "codex") return;
    clearTimeout(usageExpiry);
    usageExpiry = undefined;
    if (next.status !== "ready" || next.usage?.status !== "fresh") return;

    const usage = next.usage;
    const remaining = Math.min(usageFreshnessMs, usage.observedAt + usageFreshnessMs - Date.now());
    const makeStale = () => {
      state.codex = { ...next, usage: { ...usage, status: "stale" } };
    };
    if (remaining <= 0) makeStale();
    else {
      usageExpiry = setTimeout(() => {
        if (state.codex === next && !stop.signal.aborted) {
          makeStale();
          publish();
        }
      }, remaining);
    }
  }

  async function finishCheck(
    { provider, confirmationToken }: CheckInput,
    signal: AbortSignal,
    trigger: Trigger,
    disabled: AbortSignal
  ): Promise<ReadinessStatus | undefined> {
    const startedAt = Date.now();
    const profile = profiles[provider];
    let status: ReadinessStatus;
    let reason: string | undefined;
    let usage: UsageReading | undefined;
    try {
      signal.throwIfAborted();
      const authorizeUsage =
        provider === "codex"
          ? await binding.usageAuthorization(profile.directory, confirmationToken, signal).catch(() => undefined)
          : undefined;
      signal.throwIfAborted();
      const result = await providers[provider](profile, signal, authorizeUsage);
      signal.throwIfAborted();
      if (result.status === "ready" && provider === "codex") {
        status = await binding.check(profile.directory, result.directory, result.userId, confirmationToken, signal);
        if (status === "ready") usage = result.usage ?? { status: "unknown", reason: "unavailable" };
      } else {
        status = result.status;
        reason = result.status === "ready" ? undefined : result.reason;
        if (result.usage?.status === "unknown") usage = result.usage;
      }
    } catch {
      status = "unavailable";
      reason = signal.aborted ? "canceled" : "unexpected";
    }
    if (signal.aborted) {
      status = "canceled";
      usage = undefined;
    }

    const checkedAt = Date.now();
    host.log({
      event: "readiness.check",
      level: reason === "unexpected" ? "error" : status === "unavailable" ? "warn" : "info",
      provider,
      trigger,
      durationMs: checkedAt - startedAt,
      outcome: status,
      reason,
      usage: usage?.status,
      usageReason: usage?.status === "unknown" ? usage.reason : undefined
    });

    if (stop.signal.aborted || disabled.aborted) return;
    if (provider === "codex" && status !== "profile-changed" && status !== "canceled") binding.clear();
    const token = binding.confirmationToken;
    const setup =
      status === "ready" ||
      status === "signed-in-unverified" ||
      ((status === "unavailable" || status === "canceled") && state[provider].setup);
    setProviderState(
      provider,
      status === "profile-changed"
        ? token
          ? { status, checkedAt, confirmationToken: token, setup: true }
          : { status: "unavailable", checkedAt, setup: state[provider].setup }
        : { status, checkedAt, setup, ...(usage ? { usage } : {}) }
    );
    publish();
    return status;
  }

  function check(
    input: CheckInput,
    requestSignal: AbortSignal,
    trigger: Trigger = "manual"
  ): Promise<ReadinessStatus | undefined> {
    const { provider, confirmationToken } = input;
    if (
      requestSignal.aborted ||
      stop.signal.aborted ||
      state[provider].status === "disabled" ||
      (confirmationToken !== undefined && (provider !== "codex" || confirmationToken !== binding.confirmationToken))
    ) {
      return Promise.resolve(undefined);
    }

    const active = inFlight.get(provider);
    if (active) {
      return active.signal.aborted ||
        (confirmationToken !== undefined && confirmationToken !== active.confirmationToken)
        ? active.done.then(() => check(input, requestSignal, trigger))
        : active.done;
    }

    const cancel = new AbortController();
    const signal = AbortSignal.any([stop.signal, requestSignal, cancel.signal]);
    setProviderState(provider, { status: "checking", checkedAt: null, setup: state[provider].setup });
    publish();
    const done = finishCheck(input, signal, trigger, cancel.signal).finally(() => inFlight.delete(provider));
    inFlight.set(provider, { signal, cancel, confirmationToken, done });
    return done;
  }

  return {
    check,
    setEnabled(provider: ProviderId, enabled: boolean): boolean {
      const previous = state[provider];
      if (stop.signal.aborted || (previous.status !== "disabled") === enabled) return false;
      if (!enabled) {
        inFlight.get(provider)?.cancel.abort();
        if (provider === "codex") binding.clear();
      }
      setProviderState(provider, unchecked(enabled, previous.setup));
      publish();
      return true;
    },
    async checkBoth(signal: AbortSignal = stop.signal, trigger: Trigger = "manual"): Promise<void> {
      await Promise.all([
        check({ provider: "codex" }, signal, trigger),
        check({ provider: "claude" }, signal, trigger)
      ]);
    },
    async confirmCodex(signal: AbortSignal): Promise<boolean> {
      const token = binding.confirmationToken;
      if (!token) return false;
      return (await check({ provider: "codex", confirmationToken: token }, signal)) === "ready";
    },
    read(): ReadinessState {
      return { ...state };
    },
    async close(): Promise<void> {
      stop.abort();
      clearTimeout(usageExpiry);
      await Promise.allSettled(Array.from(inFlight.values(), ({ done }) => done));
    }
  };
}

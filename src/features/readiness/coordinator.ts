import { randomUUID } from "node:crypto";

import type { CheckInput, ReadinessSnapshot, ReadinessState, ReadinessStatus } from "@/contracts/readiness";
import { type ProfileSettings, type Provider, type ProviderId, providerIds } from "@/providers/types";

import { type BindingStore, createCodexBinding } from "./codex-binding";

type Check = {
  controller: AbortController;
  signal: AbortSignal;
  confirmationToken: string | undefined;
  done: Promise<void>;
};

export type ReadinessHost = {
  readProfiles(signal: AbortSignal): Promise<Record<ProviderId, ProfileSettings>>;
  publish(snapshot: ReadinessSnapshot, signal: AbortSignal): void;
  log(event: {
    event: "readiness.check" | "settings.read";
    level: "info" | "warn" | "error";
    outcome: ReadinessStatus;
    provider?: ProviderId;
    durationMs?: number;
    reason?: string;
  }): void;
  codexBinding: BindingStore;
};

export type Readiness = ReturnType<typeof createReadiness>;

export function createReadiness(host: ReadinessHost, providers: Record<ProviderId, Provider>) {
  const stop = new AbortController();
  const session = randomUUID();
  const binding = createCodexBinding(host.codexBinding);
  const inFlight = new Map<ProviderId, Check>();
  const profiles: Record<ProviderId, ProfileSettings | null> = { codex: null, claude: null };
  const state: ReadinessState = {
    codex: { status: "not-configured", checkedAt: null },
    claude: { status: "not-configured", checkedAt: null }
  };
  let settingsRevision = 0;
  let revision = 0;

  function snapshot(): ReadinessSnapshot {
    return { session, revision, providers: { ...state } };
  }

  function publish(): void {
    if (!stop.signal.aborted) {
      revision += 1;
      host.publish(snapshot(), stop.signal);
    }
  }

  function applyProfile(provider: ProviderId, profile: ProfileSettings | null): boolean {
    if (
      profile?.directory === profiles[provider]?.directory &&
      profile?.executable === profiles[provider]?.executable &&
      (profile || state[provider].status === "unavailable")
    ) {
      return false;
    }

    profiles[provider] = profile;
    inFlight.get(provider)?.controller.abort();
    if (provider === "codex") {
      binding.clear();
    }
    const status = profile === null ? "unavailable" : profile.directory ? "not-checked" : "not-configured";
    state[provider] = { status, checkedAt: null };
    return true;
  }

  async function refreshSettings(): Promise<void> {
    const revision = ++settingsRevision;
    let values: Record<ProviderId, ProfileSettings> | null;
    try {
      values = await host.readProfiles(stop.signal);
    } catch {
      if (stop.signal.aborted || revision !== settingsRevision) {
        return;
      }
      values = null;
      host.log({ event: "settings.read", level: "warn", outcome: "unavailable" });
    }

    if (stop.signal.aborted || revision !== settingsRevision) {
      return;
    }
    const changes = providerIds.map((provider) => applyProfile(provider, values?.[provider] ?? null));
    if (changes.includes(true)) {
      publish();
    }
  }

  async function finishCheck(
    provider: ProviderId,
    profile: ProfileSettings,
    signal: AbortSignal,
    confirmationToken?: string
  ): Promise<void> {
    const startedAt = Date.now();
    let status: ReadinessStatus;
    let reason: string | undefined;
    try {
      signal.throwIfAborted();
      const result = await providers[provider](profile, signal);
      if (result.status === "ready" && provider === "codex") {
        status = await binding.check(profile.directory, result.directory, result.userId, confirmationToken, signal);
      } else {
        status = result.status;
        reason = result.status === "ready" ? undefined : result.reason;
      }
    } catch {
      reason = signal.aborted ? "canceled" : "unexpected";
      status = "unavailable";
    }
    if (signal.aborted) {
      status = "canceled";
    }

    const checkedAt = Date.now();
    host.log({
      event: "readiness.check",
      level: reason === "unexpected" ? "error" : status === "unavailable" ? "warn" : "info",
      provider,
      durationMs: checkedAt - startedAt,
      outcome: status,
      reason
    });

    if (!stop.signal.aborted && profiles[provider] === profile) {
      if (provider === "codex" && status !== "profile-changed") {
        binding.clear();
      }
      const token = binding.confirmationToken;
      state[provider] =
        status === "profile-changed"
          ? token
            ? { status, checkedAt, confirmationToken: token }
            : { status: "unavailable", checkedAt }
          : { status, checkedAt };
      publish();
    }
  }

  function check(provider: ProviderId, requestSignal: AbortSignal, confirmationToken?: string): Promise<void> {
    const active = inFlight.get(provider);
    if (active) {
      if (active.signal.aborted || (confirmationToken && confirmationToken !== active.confirmationToken)) {
        return active.done.then(async () => {
          await waitForSettings();
          await check(provider, requestSignal, confirmationToken);
        });
      }
      return active.done;
    }

    const profile = profiles[provider];
    if (
      !profile?.directory ||
      requestSignal.aborted ||
      stop.signal.aborted ||
      (confirmationToken && confirmationToken !== binding.confirmationToken)
    ) {
      return Promise.resolve();
    }

    const controller = new AbortController();
    const signal = AbortSignal.any([stop.signal, requestSignal, controller.signal]);
    state[provider] = { status: "checking", checkedAt: null };
    publish();
    const done = finishCheck(provider, profile, signal, confirmationToken).finally(() => inFlight.delete(provider));
    inFlight.set(provider, { controller, signal, confirmationToken, done });
    return done;
  }

  let settingsReady = refreshSettings();

  async function waitForSettings(): Promise<void> {
    let pending: Promise<void>;
    do {
      pending = settingsReady;
      await pending;
    } while (pending !== settingsReady);
  }

  return {
    profileChanged(provider: ProviderId): void {
      inFlight.get(provider)?.controller.abort();
      settingsReady = refreshSettings();
    },
    async read(): Promise<ReadinessSnapshot> {
      await waitForSettings();
      return snapshot();
    },
    async check(input: CheckInput, signal: AbortSignal): Promise<ReadinessSnapshot> {
      await waitForSettings();
      await check(input.provider, signal, input.confirmationToken);
      return snapshot();
    },
    async checkConfigured(signal: AbortSignal): Promise<boolean> {
      await waitForSettings();
      const configured = providerIds.filter((provider) => profiles[provider]?.directory);
      await Promise.all(configured.map((provider) => check(provider, signal)));
      return configured.length > 0;
    },
    async close(): Promise<void> {
      stop.abort();
      await Promise.allSettled([settingsReady, ...Array.from(inFlight.values(), ({ done }) => done)]);
    }
  };
}

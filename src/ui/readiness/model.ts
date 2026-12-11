import type { PanelContext } from "orca";
import { atom, read, set, update } from "orca";

import { type ProviderId, type ReadinessSnapshot, isReadinessSnapshot, providerIds } from "@/contracts/readiness";
import { onReadinessChanged, requestProviderCheck, requestReadinessState } from "@/platform/orca/panel";

type CheckActivity = {
  id: number;
  controller: AbortController;
  removePanelAbort: () => void;
};

type ReadinessModel = {
  snapshot: ReturnType<typeof atom<ReadinessSnapshot | null>>;
  loading: ReturnType<typeof atom<boolean>>;
  checking: ReturnType<typeof atom<Record<ProviderId, boolean>>>;
  checkErrors: ReturnType<typeof atom<Record<ProviderId, string | null>>>;
  loadError: ReturnType<typeof atom<string | null>>;
};

export const readiness: ReadinessModel = {
  snapshot: atom<ReadinessSnapshot | null>(null),
  loading: atom(true),
  checking: atom<Record<ProviderId, boolean>>({ codex: false, claude: false }),
  checkErrors: atom<Record<ProviderId, string | null>>({ codex: null, claude: null }),
  loadError: atom<string | null>(null)
};

let panelSignal: AbortSignal | undefined;
let nextCheckId = 0;
let eventCount = 0;
let knownSessions = new Set<string>();
const activeChecks: Partial<Record<ProviderId, CheckActivity>> = {};

function requestErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "timeout") {
    return "The check timed out. Try again.";
  }
  return "The check could not finish. Try again.";
}

function acceptSnapshot(incoming: ReadinessSnapshot, eventsAtStart?: number): void {
  const current = read(readiness.snapshot);

  if (!current) {
    knownSessions.add(incoming.session);
    set(readiness.snapshot, incoming);
    return;
  }

  if (incoming.session === current.session) {
    if (incoming.revision > current.revision) set(readiness.snapshot, incoming);
    return;
  }

  if (!knownSessions.has(incoming.session) && (eventsAtStart === undefined || eventCount === eventsAtStart)) {
    knownSessions.add(current.session);
    knownSessions.add(incoming.session);
    set(readiness.snapshot, incoming);
  }
}

function acceptEventSnapshot(incoming: ReadinessSnapshot): void {
  eventCount += 1;
  acceptSnapshot(incoming);
}

async function loadInitialState(signal: AbortSignal): Promise<void> {
  const eventsAtStart = eventCount;

  try {
    const result = await requestReadinessState(signal);
    if (!isReadinessSnapshot(result)) throw new Error("Invalid status response");
    if (signal.aborted) return;
    acceptSnapshot(result, eventsAtStart);
    set(readiness.loadError, null);
  } catch (error) {
    if (!signal.aborted) set(readiness.loadError, requestErrorMessage(error));
  } finally {
    if (!signal.aborted) set(readiness.loading, false);
  }
}

export async function checkProvider(provider: ProviderId, confirmationToken?: string): Promise<void> {
  const signal = panelSignal;
  if (!signal || signal.aborted) return;
  if (confirmationToken !== undefined) {
    const currentCodexState = read(readiness.snapshot)?.providers.codex;
    if (
      provider !== "codex" ||
      currentCodexState?.status !== "profile-changed" ||
      currentCodexState.confirmationToken !== confirmationToken
    ) {
      return;
    }
  }

  activeChecks[provider]?.controller.abort();
  activeChecks[provider]?.removePanelAbort();

  const controller = new AbortController();
  const abortWithPanel = () => controller.abort();
  signal.addEventListener("abort", abortWithPanel, { once: true });

  const id = ++nextCheckId;
  const activity: CheckActivity = {
    id,
    controller,
    removePanelAbort: () => signal.removeEventListener("abort", abortWithPanel)
  };
  activeChecks[provider] = activity;

  const eventsAtStart = eventCount;
  update(readiness.checking, (current) => ({ ...current, [provider]: true }));
  update(readiness.checkErrors, (current) => ({ ...current, [provider]: null }));

  try {
    const result = await requestProviderCheck(provider, confirmationToken, controller.signal);
    if (!isReadinessSnapshot(result)) throw new Error("Invalid status response");
    if (controller.signal.aborted || activeChecks[provider]?.id !== id) return;

    acceptSnapshot(result, eventsAtStart);
  } catch (error) {
    if (!controller.signal.aborted && activeChecks[provider]?.id === id) {
      update(readiness.checkErrors, (current) => ({ ...current, [provider]: requestErrorMessage(error) }));
    }
  } finally {
    activity.removePanelAbort();
    if (activeChecks[provider]?.id === id) {
      delete activeChecks[provider];
      update(readiness.checking, (current) => ({ ...current, [provider]: false }));
    }
  }
}

export function setupReadiness(context: PanelContext): () => void {
  panelSignal = context.signal;
  nextCheckId = 0;
  eventCount = 0;
  knownSessions = new Set();

  context.subscriptions.push(
    onReadinessChanged((payload) => {
      if (!isReadinessSnapshot(payload)) return;

      acceptEventSnapshot(payload);
      set(readiness.loadError, null);
      set(readiness.loading, false);
      set(readiness.checkErrors, { codex: null, claude: null });
    })
  );

  void loadInitialState(context.signal);

  return () => {
    for (const provider of providerIds) {
      activeChecks[provider]?.controller.abort();
      activeChecks[provider]?.removePanelAbort();
      delete activeChecks[provider];
    }
    panelSignal = undefined;
  };
}

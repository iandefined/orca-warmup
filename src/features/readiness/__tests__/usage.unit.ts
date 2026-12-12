import { expect, test, vi } from "vite-plus/test";

import { type ReadinessHost, createReadiness } from "@/features/readiness";
import type { Provider } from "@/providers/types";
import type { ReadinessState } from "@/types/readiness";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

test("published usage expires without polling and is cleared when the profile changes", async () => {
  vi.useFakeTimers({ now: 1_797_000_000_000 });
  const directory = "C:\\Profiles\\Codex";
  let userId = "fixture-original";
  let persisted: unknown = null;
  const published: ReadinessState[] = [];
  const host: ReadinessHost = {
    codexBinding: {
      read: async () => persisted,
      write: async (binding) => {
        persisted = binding;
      }
    },
    publish: (snapshot) => {
      published.push(snapshot);
    },
    log() {}
  };
  const codex = vi.fn(async () => ({
    status: "ready" as const,
    directory,
    userId,
    usage: {
      status: "fresh" as const,
      source: "app-server" as const,
      observedAt: Date.now(),
      ordinaryUsageAllowed: null,
      buckets: [
        {
          id: "codex",
          name: null,
          primary: { usedPercent: 20, durationMinutes: 300, resetsAt: null },
          secondary: null,
          restricted: null
        }
      ]
    }
  }));
  const readiness = createReadiness(
    host,
    {
      codex,
      claude: async () => ({ status: "signed-in-unverified", usage: { status: "unknown", reason: "unsupported" } })
    },
    {
      codex: { directory, executable: "" },
      claude: { directory: "C:\\Profiles\\Claude", executable: "" }
    }
  );
  const signal = new AbortController().signal;
  try {
    await readiness.checkBoth(signal);
    const fresh = readiness.read();
    expect(fresh.codex).toMatchObject({ status: "ready", usage: { status: "fresh" } });
    expect(fresh.claude).toMatchObject({ status: "signed-in-unverified", usage: { status: "unknown" } });

    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(published.at(-1)?.codex).toMatchObject({
      status: "ready",
      usage: { status: "stale", observedAt: 1_797_000_000_000 }
    });
    expect(codex).toHaveBeenCalledTimes(1);

    readiness.setEnabled("codex", false);
    expect(readiness.read().codex).toEqual({ status: "disabled", checkedAt: null, setup: true });
    readiness.setEnabled("codex", true);
    const recheck = readiness.check({ provider: "codex" }, signal, "automatic");
    expect(readiness.read().codex).toEqual({ status: "checking", checkedAt: null, setup: true });
    await recheck;

    userId = "fixture-other";
    await readiness.check({ provider: "codex" }, signal, "automatic");
    expect(readiness.read().codex).toMatchObject({ status: "profile-changed" });
    expect(readiness.read().codex).not.toHaveProperty("usage");
  } finally {
    await readiness.close();
    vi.useRealTimers();
  }
});

test("disabling a provider cancels its active check, and re-enabling cannot publish the old result", async () => {
  const directory = "C:\\Profiles\\Codex";
  const pending = deferred<{ status: "ready"; directory: string; userId: string }>();
  const entered = deferred<AbortSignal>();
  const write = vi.fn(async () => {});
  const codex = vi
    .fn<Provider>(async () => ({ status: "signed-out" }))
    .mockImplementationOnce((_profile, signal) => {
      entered.resolve(signal);
      return pending.promise;
    });
  const profile = { directory, executable: "" };
  const readiness = createReadiness(
    { codexBinding: { read: async () => null, write }, publish() {}, log() {} },
    { codex, claude: async () => ({ status: "signed-out" }) },
    { codex: profile, claude: profile }
  );
  const signal = new AbortController().signal;
  try {
    const active = readiness.check({ provider: "codex" }, signal, "automatic");
    const activeSignal = await entered.promise;
    readiness.setEnabled("codex", false);
    expect(activeSignal.aborted).toBe(true);
    await readiness.checkBoth();
    expect(codex).toHaveBeenCalledTimes(1);
    expect(readiness.read().codex).toMatchObject({ status: "disabled", setup: false });

    readiness.setEnabled("codex", true);
    const next = readiness.check({ provider: "codex" }, signal);
    pending.resolve({ status: "ready", directory, userId: "old-fixture" });
    await Promise.all([active, next]);
    expect(codex).toHaveBeenCalledTimes(2);
    expect(write).not.toHaveBeenCalled();
    expect(readiness.read().codex).toMatchObject({ status: "signed-out", setup: false });
  } finally {
    pending.resolve({ status: "ready", directory, userId: "old-fixture" });
    await readiness.close();
  }
});

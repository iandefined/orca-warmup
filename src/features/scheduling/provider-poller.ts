import { warmUpInterval } from "@/constants/preferences";
import { warmUpIntervalSchema } from "@/types/preferences";

const minuteMs = 60_000;

type PollerHost = {
  readInterval(signal: AbortSignal): Promise<unknown>;
  check(signal: AbortSignal): Promise<void>;
  log(reason: "settings" | "check"): void;
};

export function createProviderPoller(host: PollerHost) {
  const stop = new AbortController();
  let minutes: number = warmUpInterval.default;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settings: AbortController | undefined;
  let activeCheck: Promise<void> | undefined;

  function arm(): void {
    clearTimeout(timer);
    timer = setTimeout(tick, minutes * minuteMs);
  }

  async function check(): Promise<void> {
    try {
      if (!stop.signal.aborted) await host.check(stop.signal);
    } catch {
      if (!stop.signal.aborted) host.log("check");
    }
  }

  function tick(): void {
    if (stop.signal.aborted) return;
    arm();
    activeCheck ??= Promise.resolve()
      .then(check)
      .finally(() => {
        activeCheck = undefined;
      });
  }

  async function readInterval(signal: AbortSignal): Promise<void> {
    try {
      const value = await host.readInterval(signal);
      if (signal.aborted) return;
      const interval = warmUpIntervalSchema.safeParse(value ?? warmUpInterval.default);
      if (!interval.success) {
        host.log("settings");
        return;
      }
      if (interval.data === minutes) return;
      minutes = interval.data;
      arm();
    } catch {
      if (!signal.aborted) host.log("settings");
    }
  }

  function reload(): void {
    if (stop.signal.aborted) return;
    settings?.abort();
    settings = new AbortController();
    void readInterval(settings.signal);
  }

  tick();
  reload();

  return {
    reload,
    async close(): Promise<void> {
      stop.abort();
      settings?.abort();
      clearTimeout(timer);
      await activeCheck;
    }
  };
}

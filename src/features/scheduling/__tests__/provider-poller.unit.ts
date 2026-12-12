import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

import { warmUpInterval } from "@/constants/preferences";
import { createProviderPoller } from "@/features/scheduling";

const minute = 60_000;

function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

function mockHost(interval?: unknown) {
  return {
    readInterval: vi.fn<(signal: AbortSignal) => Promise<unknown>>(async () => interval),
    check: vi.fn<(signal: AbortSignal) => Promise<void>>(async () => {}),
    log: vi.fn()
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test.each([undefined, warmUpInterval.minimum, warmUpInterval.maximum])(
  "checks on activation and once per configured interval (%s)",
  async (interval) => {
    const host = mockHost(interval);
    const poller = createProviderPoller(host);

    await vi.advanceTimersByTimeAsync(0);
    expect(host.check).toHaveBeenCalledExactlyOnceWith(expect.any(AbortSignal));

    const delay = (interval ?? 5) * minute;
    await vi.advanceTimersByTimeAsync(delay - 1);
    expect(host.check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(delay + 1);
    expect(host.check).toHaveBeenCalledTimes(3);
    expect(host.log).not.toHaveBeenCalled();
    await poller.close();
  }
);

test("a slow check skips elapsed ticks and resumes at the next interval", async () => {
  const host = mockHost(1);
  const startup = defer<void>();
  host.check.mockReturnValueOnce(startup.promise);
  const poller = createProviderPoller(host);

  await vi.advanceTimersByTimeAsync(3.5 * minute);
  expect(host.check).toHaveBeenCalledTimes(1);

  startup.resolve();
  await vi.advanceTimersByTimeAsync(minute / 2 - 1);
  expect(host.check).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(host.check).toHaveBeenCalledTimes(2);
  await poller.close();
});

test("settings changes re-arm the timer and unchanged settings preserve cadence", async () => {
  const host = mockHost(5);
  const poller = createProviderPoller(host);
  await vi.advanceTimersByTimeAsync(minute);

  host.readInterval.mockResolvedValue(2);
  poller.reload();
  await vi.advanceTimersByTimeAsync(minute);
  poller.reload();
  await vi.advanceTimersByTimeAsync(minute - 1);
  expect(host.check).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1);
  expect(host.check).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(1);
  await poller.close();
});

test("only the latest settings request can change the timer", async () => {
  const host = mockHost(5);
  const stale = defer<unknown>();
  host.readInterval.mockReturnValueOnce(stale.promise);
  const poller = createProviderPoller(host);
  await vi.advanceTimersByTimeAsync(0);
  expect(host.check).toHaveBeenCalledTimes(1);

  host.readInterval.mockResolvedValue(2);
  poller.reload();
  expect(host.readInterval.mock.calls[0]![0].aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(minute);
  stale.resolve(30);
  await vi.advanceTimersByTimeAsync(minute);
  expect(host.check).toHaveBeenCalledTimes(2);
  await poller.close();
});

test("invalid settings preserve the last cadence and failed checks wait for the next tick", async () => {
  const host = mockHost(2);
  host.check.mockRejectedValueOnce(new Error("Unavailable"));
  const poller = createProviderPoller(host);
  await vi.advanceTimersByTimeAsync(0);
  expect(host.log).toHaveBeenLastCalledWith("check");

  for (const value of [0, 1.5, 1441, "1", NaN, Infinity]) {
    host.readInterval.mockResolvedValueOnce(value);
    poller.reload();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.log).toHaveBeenLastCalledWith("settings");
  }
  host.readInterval.mockRejectedValueOnce(new Error("Unavailable"));
  poller.reload();
  await vi.advanceTimersByTimeAsync(2 * minute - 1);
  expect(host.log).toHaveBeenCalledTimes(8);
  expect(host.check).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(host.check).toHaveBeenCalledTimes(2);
  await poller.close();
});

test("shutdown aborts active work and clears the timer", async () => {
  const host = mockHost(1);
  const settings = defer<unknown>();
  host.readInterval.mockReturnValueOnce(settings.promise);
  host.check.mockImplementationOnce(
    (signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      })
  );
  const poller = createProviderPoller(host);
  await vi.advanceTimersByTimeAsync(0);
  await poller.close();

  expect(host.readInterval.mock.calls[0]![0].aborted).toBe(true);
  expect(host.check.mock.calls[0]![0].aborted).toBe(true);
  settings.resolve(1);
  poller.reload();
  await vi.advanceTimersByTimeAsync(60 * minute);
  expect(vi.getTimerCount()).toBe(0);
  expect(host.readInterval).toHaveBeenCalledTimes(1);
  expect(host.check).toHaveBeenCalledTimes(1);
  expect(host.log).not.toHaveBeenCalled();
});

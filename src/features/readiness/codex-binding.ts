import { createHash, randomUUID } from "node:crypto";
import { win32 } from "node:path";

import { isRecord } from "@/contracts/json";

type Binding = { selection: string; directory: string; identity: string };
type Candidate = Binding & { token: string };
type BindingStatus = "ready" | "unavailable" | "profile-changed" | "canceled";

export type BindingStore = {
  read(signal: AbortSignal): Promise<unknown>;
  write(binding: Binding, signal: AbortSignal): Promise<void>;
};

function fingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function isFingerprint(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isBinding(value: unknown): value is Binding {
  return isRecord(value) && [value.selection, value.directory, value.identity].every(isFingerprint);
}

function matchesBinding(left: Binding, right: Binding): boolean {
  return left.selection === right.selection && left.directory === right.directory && left.identity === right.identity;
}

export function createCodexBinding(store: BindingStore) {
  let candidate: Candidate | undefined;

  async function check(
    selection: string,
    directory: string,
    userId: string,
    confirmationToken: string | undefined,
    signal: AbortSignal
  ): Promise<BindingStatus> {
    const binding = {
      selection: fingerprint(win32.normalize(selection).toLowerCase()),
      directory: fingerprint(directory),
      identity: fingerprint(userId)
    };
    const existing = await store.read(signal);
    signal.throwIfAborted();
    if (existing !== null && !isBinding(existing)) {
      return "unavailable";
    }
    if (existing && matchesBinding(existing, binding)) {
      candidate = undefined;
      return "ready";
    }

    const changed =
      existing &&
      (existing.selection === binding.selection || existing.directory === binding.directory) &&
      (existing.directory !== binding.directory || existing.identity !== binding.identity);
    if (changed) {
      if (!candidate || !matchesBinding(candidate, binding)) {
        candidate = { ...binding, token: randomUUID() };
      }
      if (candidate.token !== confirmationToken) {
        return "profile-changed";
      }
    } else if (confirmationToken) {
      return "canceled";
    }

    signal.throwIfAborted();
    await store.write(binding, signal);
    candidate = undefined;
    return "ready";
  }

  return {
    check,
    get confirmationToken() {
      return candidate?.token;
    },
    clear() {
      candidate = undefined;
    }
  };
}

import { createHash, randomUUID } from "node:crypto";
import { normalize } from "node:path";

import { isWindows } from "std-env";
import { z } from "zod";

import type { AuthorizeUsage } from "@/providers/types";

const fingerprintSchema = z.string().regex(/^[a-f0-9]{64}$/);
const bindingSchema = z.object({
  selection: fingerprintSchema,
  directory: fingerprintSchema,
  identity: fingerprintSchema
});
const storedBindingSchema = bindingSchema.nullable();

type Binding = z.infer<typeof bindingSchema>;
type Candidate = Binding & { token: string };
type BindingStatus = "ready" | "unavailable" | "profile-changed" | "canceled";

export type BindingStore = {
  read(signal: AbortSignal): Promise<unknown>;
  write(binding: Binding, signal: AbortSignal): Promise<void>;
};

function fingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function matchesBinding(left: Binding, right: Binding): boolean {
  return left.selection === right.selection && left.directory === right.directory && left.identity === right.identity;
}

function evidence(selection: string, directory: string, userId: string): Binding {
  const normalizedSelection = normalize(selection);
  return {
    selection: fingerprint(isWindows ? normalizedSelection.toLowerCase() : normalizedSelection),
    directory: fingerprint(directory),
    identity: fingerprint(userId)
  };
}

function requiresConfirmation(existing: Binding | null, binding: Binding): boolean {
  return existing !== null && (existing.directory !== binding.directory || existing.identity !== binding.identity);
}

export function createCodexBinding(store: BindingStore) {
  let candidate: Candidate | undefined;

  async function usageAuthorization(
    selection: string,
    confirmationToken: string | undefined,
    signal: AbortSignal
  ): Promise<AuthorizeUsage> {
    const previous = storedBindingSchema.safeParse(await store.read(signal));
    return (directory, userId) => {
      if (signal.aborted || !previous.success) return false;
      const binding = evidence(selection, directory, userId);
      if (confirmationToken !== undefined) {
        return candidate !== undefined && candidate.token === confirmationToken && matchesBinding(candidate, binding);
      }
      return !requiresConfirmation(previous.data, binding);
    };
  }

  async function check(
    selection: string,
    directory: string,
    userId: string,
    confirmationToken: string | undefined,
    signal: AbortSignal
  ): Promise<BindingStatus> {
    const binding = evidence(selection, directory, userId);
    const existing = await store.read(signal);
    signal.throwIfAborted();
    const parsed = storedBindingSchema.safeParse(existing);
    if (!parsed.success) {
      return "unavailable";
    }
    const previous = parsed.data;
    if (previous && matchesBinding(previous, binding)) {
      candidate = undefined;
      return confirmationToken === undefined ? "ready" : "canceled";
    }

    if (requiresConfirmation(previous, binding)) {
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
    usageAuthorization,
    get confirmationToken() {
      return candidate?.token;
    },
    clear() {
      candidate = undefined;
    }
  };
}

import { isWindows } from "std-env";
import { expect, test } from "vite-plus/test";

import { type ReadinessHost, createReadiness } from "@/features/readiness";

const directory = isWindows ? "C:\\Profiles\\Codex" : "/profiles/Codex";

test("allows an initial Codex binding and fails closed for malformed persisted data", async () => {
  let persisted: unknown = null;
  const writes: unknown[] = [];
  const quotaAuthorizations: boolean[] = [];
  const host: ReadinessHost = {
    codexBinding: {
      read: async () => persisted,
      write: async (binding) => {
        persisted = binding;
        writes.push(binding);
      }
    },
    publish() {},
    log() {}
  };
  const providers = {
    codex: async ({ directory: selectedDirectory }, _signal, authorizeUsage) => {
      quotaAuthorizations.push(authorizeUsage?.(selectedDirectory, "fixture-user") ?? false);
      return { status: "ready" as const, directory: selectedDirectory, userId: "fixture-user" };
    },
    claude: async () => ({ status: "unavailable" as const })
  } satisfies Parameters<typeof createReadiness>[1];
  const readiness = createReadiness(host, providers, {
    codex: { directory, executable: "" },
    claude: { directory: "", executable: "" }
  });
  const signal = new AbortController().signal;

  try {
    await readiness.check({ provider: "codex" }, signal, "automatic");
    expect(readiness.read().codex.status).toBe("ready");
    expect(quotaAuthorizations).toEqual([true]);
    expect(writes).toHaveLength(1);

    persisted = {};
    await readiness.check({ provider: "codex" }, signal, "automatic");
    expect(readiness.read().codex.status).toBe("unavailable");
    expect(quotaAuthorizations).toEqual([true, false]);
    expect(writes).toHaveLength(1);
  } finally {
    await readiness.close();
  }
});

test("preserves an M1 Codex binding across sessions and requires confirmation for a different sign-in", async () => {
  const posixHash = "f1c0be63a1857ec52dc891cf64cfdb5b17566edd516b53ef80e1f1dd9e4b2ae4";
  const original = {
    selection: isWindows ? "a44859b96b5fe58999536dd3b8dbb56ac2926d069da8218323b84ac3e03661d5" : posixHash,
    directory: isWindows ? "9deed72b2e91600f974922c1c89e93277512653faffa303be9d2aef96e01d6e9" : posixHash,
    identity: "ab0c001154b7e8ed88dd3ad51eaba4bb2788e1533c347f4e90f76163e1ba300e"
  };
  const writes: unknown[] = [];
  let persisted: unknown = original;
  let userId = "fixture-original";
  let holdProbe: Promise<void> | undefined;
  const quotaAuthorizations: boolean[] = [];
  const host: ReadinessHost = {
    codexBinding: {
      read: async () => persisted,
      write: async (binding) => {
        persisted = binding;
        writes.push(binding);
      }
    },
    publish() {},
    log() {}
  };
  const providers = {
    codex: async ({ directory }, _signal, authorizeUsage) => {
      await holdProbe;
      quotaAuthorizations.push(authorizeUsage?.(directory, userId) ?? false);
      return { status: "ready" as const, directory, userId };
    },
    claude: async () => ({ status: "unavailable" as const })
  } satisfies Parameters<typeof createReadiness>[1];
  const profiles = { codex: { directory, executable: "" }, claude: { directory: "", executable: "" } };
  const readiness = createReadiness(host, providers, profiles);
  const signal = new AbortController().signal;

  try {
    await readiness.check({ provider: "codex" }, signal, "automatic");
    expect(readiness.read().codex.status).toBe("ready");
    expect(writes).toEqual([]);

    userId = "fixture-temporary";
    await readiness.check({ provider: "codex" }, signal, "automatic");
    const state = readiness.read().codex;
    if (state.status !== "profile-changed") {
      throw new Error(`Expected confirmation for the new sign-in, got ${state.status}`);
    }
    expect(writes).toEqual([]);
    userId = "fixture-next";
    expect(await readiness.confirmCodex(signal)).toBe(false);
    expect(readiness.read().codex).toMatchObject({ status: "profile-changed" });
    expect(writes).toEqual([]);

    expect(await readiness.confirmCodex(signal)).toBe(true);
    expect(readiness.read().codex.status).toBe("ready");
    expect(quotaAuthorizations).toEqual([true, false, false, true]);
    expect(writes).toEqual([
      { ...original, identity: "cb3aa06db7d4174f063b9f0e40ede1c72ff73e64a7842a8a24768ce6ee4e0918" }
    ]);

    userId = "fixture-unconfirmed";
    await readiness.check({ provider: "codex" }, signal, "automatic");
    userId = "fixture-next";
    let release: () => void = () => undefined;
    holdProbe = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ordinary = readiness.check({ provider: "codex" }, signal, "automatic");
    const confirmation = readiness.confirmCodex(signal);
    release();
    await ordinary;
    expect(await confirmation).toBe(false);
    expect(readiness.read().codex.status).toBe("ready");
    expect(writes).toHaveLength(1);

    const other = createReadiness(host, providers, {
      ...profiles,
      codex: { directory: isWindows ? "C:\\Other" : "/profiles/Other", executable: "" }
    });
    try {
      await other.check({ provider: "codex" }, signal, "automatic");
      expect(other.read().codex.status).toBe("profile-changed");
      expect(quotaAuthorizations.at(-1)).toBe(false);
      expect(writes).toHaveLength(1);
    } finally {
      await other.close();
    }
  } finally {
    await readiness.close();
  }
});

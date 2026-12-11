import { expect, test } from "vite-plus/test";

import { type ReadinessHost, createReadiness } from "@/features/readiness";

test("preserves an M1 Codex binding across sessions and requires confirmation for a different sign-in", async () => {
  const directory = "C:\\Profiles\\Codex";
  const original = {
    selection: "a44859b96b5fe58999536dd3b8dbb56ac2926d069da8218323b84ac3e03661d5",
    directory: "9deed72b2e91600f974922c1c89e93277512653faffa303be9d2aef96e01d6e9",
    identity: "ab0c001154b7e8ed88dd3ad51eaba4bb2788e1533c347f4e90f76163e1ba300e"
  };
  const writes: unknown[] = [];
  let persisted: unknown = original;
  let userId = "fixture-original";
  let selected = directory;
  let probes = 0;
  const host: ReadinessHost = {
    readProfiles: async () => ({
      codex: { directory: selected, executable: "" },
      claude: { directory: "", executable: "" }
    }),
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
  const readiness = createReadiness(host, {
    codex: async ({ directory }) => {
      probes += 1;
      return { status: "ready", directory, userId };
    },
    claude: async () => ({ status: "unavailable" })
  });
  const signal = new AbortController().signal;

  try {
    const initial = await readiness.check({ provider: "codex" }, signal);
    expect(initial.providers.codex.status).toBe("ready");
    expect(writes).toEqual([]);

    userId = "fixture-next";
    const changed = await readiness.check({ provider: "codex" }, signal);
    const state = changed.providers.codex;
    if (state.status !== "profile-changed") {
      throw new Error(`Expected confirmation for the new sign-in, got ${state.status}`);
    }
    expect(writes).toEqual([]);
    selected = "C:\\Profiles\\Other";
    readiness.profileChanged("codex");
    const stale = await readiness.check({ provider: "codex", confirmationToken: state.confirmationToken }, signal);
    expect(stale.providers.codex.status).toBe("not-checked");
    expect(probes).toBe(2);
    expect(writes).toEqual([]);

    selected = directory;
    readiness.profileChanged("codex");
    const restored = (await readiness.check({ provider: "codex" }, signal)).providers.codex;
    if (restored.status !== "profile-changed") {
      throw new Error(`Expected a new confirmation after switching profiles, got ${restored.status}`);
    }
    expect(restored.confirmationToken).not.toBe(state.confirmationToken);
    const confirmed = await readiness.check(
      { provider: "codex", confirmationToken: restored.confirmationToken },
      signal
    );
    expect(confirmed.providers.codex.status).toBe("ready");
    expect(writes).toEqual([
      { ...original, identity: "cb3aa06db7d4174f063b9f0e40ede1c72ff73e64a7842a8a24768ce6ee4e0918" }
    ]);
  } finally {
    await readiness.close();
  }
});

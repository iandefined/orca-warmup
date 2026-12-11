import { assert, mockHost, mountWorker, test } from "orca/testing";

import * as workerModule from "./worker.ts";

void test("one bad profile leaves the other provider independent", async () => {
  const host = mockHost({
    capabilities: ["settings:own", "storage:own"],
    settings: { codexProfile: "relative-directory" }
  });
  const worker = await mountWorker(workerModule, { host, commands: ["warmup.check"] });
  try {
    const initial = await worker.request("warmup.state");
    assert.deepEqual(initial.providers, {
      codex: { status: "not-checked", checkedAt: null },
      claude: { status: "not-configured", checkedAt: null }
    });
    const checked = await worker.request("warmup.check", { provider: "codex" });
    assert.equal(checked.session, initial.session);
    assert.equal(checked.revision > initial.revision, true);
    assert.equal(checked.providers.codex.status, "profile-unavailable");
    assert.equal(typeof checked.providers.codex.checkedAt, "number");
    assert.deepEqual(checked.providers.claude, { status: "not-configured", checkedAt: null });
    assert.deepEqual(host.data().storage, {});
  } finally {
    await worker.deactivate();
  }
});

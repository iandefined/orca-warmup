import { assert, mockHost, mount, test } from "orca/testing";

import type { ReadinessSnapshot } from "@/contracts/readiness";

import * as panelModule from "./panel";

const session = "42d9e070-473b-4a2e-a64d-738e55728c6e";

const initialSnapshot: ReadinessSnapshot = {
  session,
  revision: 1,
  providers: {
    codex: { status: "not-checked", checkedAt: null },
    claude: { status: "signed-out", checkedAt: 1797012000000 }
  }
};

const newerSnapshot: ReadinessSnapshot = {
  ...initialSnapshot,
  revision: 3,
  providers: {
    codex: { status: "ready", checkedAt: 1797012300000 },
    claude: { status: "signed-out", checkedAt: 1797012000000 }
  }
};

const staleSnapshot: ReadinessSnapshot = {
  ...initialSnapshot,
  revision: 2
};

void test("keeps the newer readiness snapshot when an older event arrives later", async () => {
  const panel = await mount(panelModule, {
    host: mockHost({ requests: { "warmup.state": initialSnapshot } })
  });

  try {
    await panel.post("warmup.changed", newerSnapshot);
    await panel.post("warmup.changed", staleSnapshot);

    assert.ok(panel.find({ text: "Ready" }));
    assert.equal(panel.find({ text: "Not checked" }), null);
    assert.deepEqual(panel.errors, []);
  } finally {
    await panel.unmount();
  }
});

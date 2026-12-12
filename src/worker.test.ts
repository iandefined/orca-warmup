import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import { assert, mockHost, mountWorker, test } from "orca/testing";

import * as workerModule from "./worker";

void test("starts enabled providers automatically and skips disabled providers", async () => {
  const home = await mkdtemp(join(tmpdir(), "warmup-status-test-"));
  const alternate = join(home, "alternate");
  const previous = {
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    CODEX_HOME: process.env.CODEX_HOME,
    PATH: process.env.PATH
  };
  await mkdir(alternate);
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.CODEX_HOME = alternate;
  process.env.PATH = alternate;

  try {
    const host = mockHost({
      capabilities: ["settings:own", "storage:own"],
      settings: { codexIntervalMinutes: 5, codexProfile: alternate }
    });
    const commands = ["warmup.check", "warmup.confirmCodex", "warmup.open"];
    const worker = await mountWorker(workerModule, { host, commands });
    try {
      const deadline = Date.now() + 1000;
      const automaticChecks = () => worker.logs.filter((line) => line.includes('"trigger":"automatic"'));
      while (automaticChecks().length < 2 && Date.now() < deadline) {
        await setTimeout(10);
      }
      for (const provider of ["codex", "claude"]) {
        assert.ok(
          automaticChecks().some(
            (line) => line.includes(`"provider":"${provider}"`) && line.includes('"outcome":"profile-unavailable"')
          )
        );
      }
      assert.ok(host.callsOf("statusBar.update").length > 0);
      assert.ok(
        host.callsOf("statusBar.update").every((call) => {
          return JSON.stringify(call).includes('"tooltip":"Click to see provider usage and status."');
        })
      );

      const before = await worker.request("warmup.agents", undefined, { panel: "agents" });
      assert.equal(before.codex.label, "Profile unavailable");
      assert.equal(before.codex.visible, false);
      assert.equal(before.claude.label, "Profile unavailable");
      assert.equal(await worker.request("warmup.claudeAccess", undefined, { panel: "agents" }), false);
      assert.deepEqual(await worker.request("warmup.check", undefined, { panel: "agents" }), {
        hasVisibleProvider: false
      });
      assert.ok(
        worker.logs.some((line) => {
          return line.includes('"provider":"claude"') && line.includes('"trigger":"manual"');
        })
      );
      const after = await worker.request("warmup.agents", undefined, { panel: "agents" });
      assert.equal(after.claude.label, "Profile unavailable");
      assert.equal(after.claude.visible, false);
      assert.deepEqual(host.callsOf("settings.set"), []);
    } finally {
      await worker.deactivate();
    }
    assert.deepEqual(host.callsOf("statusBar.update").at(-1), {
      id: "readiness",
      text: "Warmup",
      tooltip: "Click to see provider usage and status.",
      tone: "neutral"
    });

    const disabledHost = mockHost({
      capabilities: ["settings:own", "storage:own"],
      settings: { codexEnabled: false, claudeEnabled: false }
    });
    const disabledWorker = await mountWorker(workerModule, { host: disabledHost, commands });
    try {
      const view = await disabledWorker.request("warmup.agents", undefined, { panel: "agents" });
      assert.equal(view.codex.enabled, false);
      assert.equal(view.claude.enabled, false);
      await disabledWorker.request("warmup.check", undefined, { panel: "agents" });
      await disabledWorker.command("warmup.check");
      assert.equal(disabledWorker.logs.filter((line) => line.includes('"event":"readiness.check"')).length, 0);

      await assert.rejects(
        disabledWorker.request<string>("warmup.setProvider", { provider: "toString", enabled: true }),
        /Invalid provider setting/
      );
      assert.deepEqual(disabledHost.callsOf("settings.set"), []);

      await disabledWorker.request("warmup.setProvider", { provider: "claude", enabled: true }, { panel: "agents" });
      assert.equal(disabledHost.data().settings.claudeEnabled, true);
      assert.equal((await disabledWorker.request("warmup.agents")).claude.enabled, true);
      await disabledWorker.request("warmup.check");
      assert.equal(
        disabledWorker.logs.some((line) => line.includes('"provider":"claude"')),
        true
      );
      assert.equal(
        disabledWorker.logs.some((line) => line.includes('"provider":"codex"')),
        false
      );

      await disabledWorker.request("warmup.setProvider", { provider: "claude", enabled: false }, { panel: "agents" });
      assert.equal(disabledHost.data().settings.claudeEnabled, false);
      const checkCount = disabledWorker.logs.filter((line) => line.includes('"event":"readiness.check"')).length;
      await disabledWorker.request("warmup.check");
      assert.equal(disabledWorker.logs.filter((line) => line.includes('"event":"readiness.check"')).length, checkCount);
    } finally {
      await disabledWorker.deactivate();
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(home, { recursive: true, force: true });
  }
});

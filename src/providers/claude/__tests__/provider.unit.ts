import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vite-plus/test";

import { runProcess } from "@/platform/process";
import { probeClaudeProfile } from "@/providers/claude/provider";

const profile = { executable: join(tmpdir(), "claude-fixture"), directory: join(tmpdir(), "selected") };
const signal = new AbortController().signal;

test.each([
  { expected: "signed-in-unverified", code: 0, loggedIn: true, configDirectory: profile.directory },
  { expected: "signed-out", code: 1, loggedIn: false, configDirectory: profile.directory },
  { expected: "profile-unavailable", code: 0, loggedIn: true, configDirectory: join(tmpdir(), "other") }
])("Claude reports $expected from auth status and the checked directory", async ({ expected, code, ...status }) => {
  const run: typeof runProcess = async ({ args, profile: pinned }) => {
    expect(pinned).toEqual({ variable: "CLAUDE_CONFIG_DIR", directory: profile.directory });
    if (args[0] === "--version") {
      return { kind: "exited", code: 0, stdout: "2.1.268 (Claude Code)" };
    }
    expect(args).toEqual(["auth", "status"]);
    return { kind: "exited", code, stdout: JSON.stringify(status) };
  };

  await expect(probeClaudeProfile(profile, signal, run)).resolves.toEqual({
    status: expected,
    usage: { status: "unknown", reason: "unsupported" }
  });
});

test("Claude rejects malformed auth status responses", async () => {
  const run: typeof runProcess = async ({ args }) =>
    args[0] === "--version"
      ? { kind: "exited", code: 0, stdout: "2.1.268 (Claude Code)" }
      : { kind: "exited", code: 0, stdout: "{}" };

  await expect(probeClaudeProfile(profile, signal, run)).resolves.toEqual({
    status: "unavailable",
    usage: { status: "unknown", reason: "unsupported" }
  });
});

test.each([
  { version: "2.1.268-beta (Claude Code)", expected: "cli-unsupported" },
  { version: "2.1.269-beta (Claude Code)", expected: "unavailable" }
])("Claude applies its version floor to $version", async ({ version, expected }) => {
  const run: typeof runProcess = async ({ args }) => {
    if (args[0] === "--version") return { kind: "exited", code: 0, stdout: version };
    return { kind: "exited", code: 0, stdout: "{}" };
  };

  const result = await probeClaudeProfile(profile, signal, run);
  expect(result).toEqual({
    status: expected,
    usage: { status: "unknown", reason: "unsupported" }
  });
});

test("Claude returns unsupported usage when the readiness probe is canceled", async () => {
  const controller = new AbortController();
  controller.abort();
  const run: typeof runProcess = async () => {
    throw new Error("A canceled probe must not start a process");
  };

  await expect(probeClaudeProfile(profile, controller.signal, run)).resolves.toEqual({
    status: "canceled",
    reason: "canceled",
    usage: { status: "unknown", reason: "unsupported" }
  });
});

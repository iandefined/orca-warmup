import { expect, test } from "vite-plus/test";

import { runProcess } from "@/platform/process";
import { probeClaudeProfile } from "@/providers/claude/provider";

const profile = { executable: "C:\\Tools\\claude.exe", directory: "C:\\Profiles\\selected" };
const signal = new AbortController().signal;

test.each([
  { expected: "signed-in-unverified", code: 0, loggedIn: true, configDirectory: profile.directory },
  { expected: "signed-out", code: 1, loggedIn: false, configDirectory: profile.directory },
  { expected: "profile-unavailable", code: 0, loggedIn: true, configDirectory: "C:\\Profiles\\other" }
])("Claude reports $expected from auth status and the checked directory", async ({ expected, code, ...status }) => {
  const run: typeof runProcess = async ({ args, profile: pinned }) => {
    expect(pinned).toEqual({ variable: "CLAUDE_CONFIG_DIR", directory: profile.directory });
    if (args[0] === "--version") {
      return { kind: "exited", code: 0, stdout: "2.1.268 (Claude Code)" };
    }
    expect(args).toEqual(["auth", "status"]);
    return { kind: "exited", code, stdout: JSON.stringify(status) };
  };

  await expect(probeClaudeProfile(profile, signal, run)).resolves.toEqual({ status: expected });
});

test("Claude rejects malformed auth status responses", async () => {
  const run: typeof runProcess = async ({ args }) =>
    args[0] === "--version"
      ? { kind: "exited", code: 0, stdout: "2.1.268 (Claude Code)" }
      : { kind: "exited", code: 0, stdout: "{}" };

  await expect(probeClaudeProfile(profile, signal, run)).resolves.toEqual({ status: "unavailable" });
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
  expect(result.status).toBe(expected);
});

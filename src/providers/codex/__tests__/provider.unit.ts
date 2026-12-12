import { tmpdir } from "node:os";
import { join } from "node:path";

import { isMacOS, isWindows, platform } from "std-env";
import { expect, test } from "vite-plus/test";

import { type ProcessResult, runProcess } from "@/platform/process";
import { probeCodexProfile } from "@/providers/codex/provider";

const profile = { executable: join(tmpdir(), "codex-fixture"), directory: join(tmpdir(), "selected") };
const platformOs = isWindows ? "windows" : isMacOS ? "macos" : platform;
const signal = new AbortController().signal;

test("Codex reads the account only after App Server confirms the selected native home", async () => {
  const run: typeof runProcess = async ({ args, profile: pinned, exchange, initialInput }) => {
    expect(pinned).toEqual({ variable: "CODEX_HOME", directory: profile.directory });
    if (args[0] === "--version") {
      return { kind: "exited", code: 0, stdout: "codex-cli 0.174.0\n" };
    }
    expect(args).toEqual(["app-server", "--listen", "stdio://"]);
    expect(initialInput).toContain('"method":"initialize"');
    const sent: string[] = [];
    const send = (message: string) => sent.push(message);
    exchange?.(JSON.stringify({ id: 1, result: { platformOs, codexHome: profile.directory } }), send);
    expect(sent).toEqual([
      '{"method":"initialized"}\n{"id":2,"method":"account/read","params":{"refreshToken":false}}\n'
    ]);
    const result = { account: { type: "chatgpt" }, requiresOpenaiAuth: true, userId: "fixture-user" };
    expect(exchange?.(JSON.stringify({ id: 2, result }), send)).toBe(true);
    return { kind: "exited", code: 0, stdout: "" };
  };

  await expect(probeCodexProfile(profile, signal, run)).resolves.toEqual({
    status: "ready",
    directory: profile.directory,
    userId: "fixture-user"
  });
});

test.each([
  { platformOs, codexHome: join(tmpdir(), "other") },
  { platformOs: platformOs === "windows" ? "linux" : "windows", codexHome: profile.directory }
])("Codex stops before account read when App Server resolves a different home or platform", async (result) => {
  const run: typeof runProcess = async ({ args, exchange }) => {
    if (args[0] === "--version") {
      return { kind: "exited", code: 0, stdout: "codex-cli 0.174.0" };
    }
    const send = () => {
      throw new Error("Account read must not run");
    };
    expect(exchange?.(JSON.stringify({ id: 1, result }), send)).toBe(true);
    return { kind: "exited", code: 0, stdout: "" };
  };

  await expect(probeCodexProfile(profile, signal, run)).resolves.toEqual({ status: "profile-unavailable" });
});

test("Codex reports signed-out and signed-in-unverified account responses", async () => {
  for (const [account, expected] of [
    [{ account: null, requiresOpenaiAuth: true }, "signed-out"],
    [{ account: { type: "chatgpt" }, requiresOpenaiAuth: true }, "signed-in-unverified"]
  ] as const) {
    const run: typeof runProcess = async ({ args, exchange }) => {
      if (args[0] === "--version") return { kind: "exited", code: 0, stdout: "codex-cli 0.174.0" };
      exchange?.(JSON.stringify({ id: 1, result: { platformOs, codexHome: profile.directory } }), () => undefined);
      exchange?.(JSON.stringify({ id: 2, result: account }), () => undefined);
      return { kind: "exited", code: 0, stdout: "" };
    };

    const result = await probeCodexProfile(profile, signal, run);
    expect(result.status).toBe(expected);
  }
});

test("Codex maps process failures without losing their reason", async () => {
  const run: typeof runProcess = async () => ({ kind: "failed", reason: "timeout" }) satisfies ProcessResult;
  await expect(probeCodexProfile(profile, signal, run)).resolves.toEqual({ status: "unavailable", reason: "timeout" });
});

test.each([
  { version: "codex-cli 0.174.0-beta", expected: "cli-unsupported" },
  { version: "codex-cli 0.175.0-beta", expected: "unavailable" }
])("Codex applies its version floor to $version", async ({ version, expected }) => {
  const run: typeof runProcess = async ({ args }) => {
    if (args[0] === "--version") return { kind: "exited", code: 0, stdout: version };
    return { kind: "exited", code: 0, stdout: "" };
  };

  const result = await probeCodexProfile(profile, signal, run);
  expect(result.status).toBe(expected);
});

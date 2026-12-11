import { win32 } from "node:path";

import { isRecord } from "@/contracts/json";
import { type LocalProfile, resolveProfile, runProcess } from "@/platform/process";
import { checkCliVersion, processFailure } from "@/providers/cli";
import type { ProbeResult, ProfileSettings } from "@/providers/types";

const versionPattern = /^codex-cli (\d+)\.(\d+)\.(\d+)(\S*)$/;
const minimumVersion = [0, 174, 0] as const;

function accountStatus(accountRead: unknown, directory: string): ProbeResult {
  if (!isRecord(accountRead) || typeof accountRead.requiresOpenaiAuth !== "boolean") {
    return { status: "unavailable" };
  }
  if (accountRead.account === null && accountRead.requiresOpenaiAuth) {
    return { status: "signed-out" };
  }
  if (!isRecord(accountRead.account) || accountRead.account.type !== "chatgpt") {
    return { status: "unavailable" };
  }
  if (typeof accountRead.userId !== "string" || !accountRead.userId.trim()) {
    return { status: "signed-in-unverified" };
  }
  return { status: "ready", directory, userId: accountRead.userId };
}

const initialize = JSON.stringify({
  id: 1,
  method: "initialize",
  params: { clientInfo: { name: "orca_warmup", title: "Warmup", version: "0.1.0" } }
});
const readAccount = '{"method":"initialized"}\n{"id":2,"method":"account/read","params":{"refreshToken":false}}\n';

export async function checkCodexReadiness(settings: ProfileSettings, signal: AbortSignal): Promise<ProbeResult> {
  if (signal.aborted) {
    return { status: "canceled", reason: "canceled" };
  }

  const resolution = await resolveProfile("codex", settings);
  if (resolution.kind !== "resolved") {
    return { status: resolution.kind };
  }
  return probeCodexProfile(resolution.profile, signal);
}

export async function probeCodexProfile(
  profile: LocalProfile,
  signal: AbortSignal,
  run: typeof runProcess = runProcess
): Promise<ProbeResult> {
  if (signal.aborted) {
    return { status: "canceled", reason: "canceled" };
  }

  const processProfile = { variable: "CODEX_HOME", directory: profile.directory } as const;
  const version = await checkCliVersion(
    profile.executable,
    processProfile,
    signal,
    run,
    versionPattern,
    minimumVersion
  );
  if (version) {
    return version;
  }

  let initialized = false;
  let outcome: ProbeResult = { status: "unavailable" };
  const result = await run({
    executable: profile.executable,
    args: ["app-server", "--listen", "stdio://"],
    profile: processProfile,
    signal,
    timeoutMs: 8000,
    initialInput: initialize + "\n",
    exchange(line, send) {
      const response: unknown = JSON.parse(line);
      if (!isRecord(response)) {
        throw new Error("Invalid App Server message");
      }

      if (!initialized && response.id === 1) {
        if (!isRecord(response.result) || typeof response.result.codexHome !== "string") {
          return true;
        }
        if (
          response.result.platformOs !== "windows" ||
          win32.normalize(response.result.codexHome) !== profile.directory
        ) {
          outcome = { status: "profile-unavailable" };
          return true;
        }
        initialized = true;
        send(readAccount);
      } else if (initialized && response.id === 2) {
        outcome = accountStatus(response.result, profile.directory);
        return true;
      }
    }
  });

  if (result.kind === "failed") {
    return processFailure(result);
  }
  return result.code === 0 ? outcome : { status: "unavailable" };
}

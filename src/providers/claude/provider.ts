import { homedir } from "node:os";
import { win32 } from "node:path";

import { isRecord } from "@/contracts/json";
import { type LocalProfile, type ProcessResult, resolveProfile, runProcess } from "@/platform/process";
import { checkCliVersion, processFailure } from "@/providers/cli";
import type { ProbeResult, ProfileSettings } from "@/providers/types";

const versionPattern = /^(\d+)\.(\d+)\.(\d+)(\S*) \(Claude Code\)$/;
const minimumVersion = [2, 1, 268] as const;

function authStatus(result: ProcessResult, directory: string): ProbeResult {
  if (result.kind === "failed") {
    return processFailure(result);
  }

  let response: unknown;
  try {
    response = JSON.parse(result.stdout);
  } catch {
    return { status: "unavailable" };
  }

  if (!isRecord(response) || typeof response.loggedIn !== "boolean" || typeof response.configDirectory !== "string") {
    return { status: "unavailable" };
  }
  if (win32.normalize(response.configDirectory) !== directory) {
    return { status: "profile-unavailable" };
  }
  if (result.code === 1 && !response.loggedIn) {
    return { status: "signed-out" };
  }
  return { status: result.code === 0 && response.loggedIn ? "signed-in-unverified" : "unavailable" };
}

export async function checkClaudeReadiness(settings: ProfileSettings, signal: AbortSignal): Promise<ProbeResult> {
  if (signal.aborted) {
    return { status: "canceled", reason: "canceled" };
  }

  const resolution = await resolveProfile("claude", settings, {
    extraDirectories: [win32.join(homedir(), ".local", "bin")]
  });
  if (resolution.kind !== "resolved") {
    return { status: resolution.kind };
  }
  return probeClaudeProfile(resolution.profile, signal);
}

export async function probeClaudeProfile(
  profile: LocalProfile,
  signal: AbortSignal,
  run: typeof runProcess = runProcess
): Promise<ProbeResult> {
  if (signal.aborted) {
    return { status: "canceled", reason: "canceled" };
  }

  const processProfile = { variable: "CLAUDE_CONFIG_DIR", directory: profile.directory } as const;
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

  return authStatus(
    await run({
      executable: profile.executable,
      args: ["auth", "status"],
      profile: processProfile,
      signal,
      timeoutMs: 5000
    }),
    profile.directory
  );
}

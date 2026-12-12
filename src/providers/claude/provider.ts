import { homedir } from "node:os";
import { win32 } from "node:path";

import { z } from "zod";

import { type LocalProfile, type ProcessResult, resolveProfile, runProcess } from "@/platform/process";
import { checkCliVersion, processFailure } from "@/providers/cli";
import type { ProbeResult, ProfileSettings } from "@/providers/types";
import type { UsageReading } from "@/types/usage";

const authStatusSchema = z.object({ loggedIn: z.boolean(), configDirectory: z.string() });
const versionPattern = /^(\d+)\.(\d+)\.(\d+)(\S*) \(Claude Code\)$/;
const minimumVersion = [2, 1, 268] as const;
const unsupportedUsage: UsageReading = { status: "unknown", reason: "unsupported" };

function withUnsupportedUsage(result: ProbeResult): ProbeResult {
  return { ...result, usage: unsupportedUsage };
}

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

  const parsed = authStatusSchema.safeParse(response);
  if (!parsed.success) {
    return { status: "unavailable" };
  }
  if (win32.normalize(parsed.data.configDirectory) !== directory) {
    return { status: "profile-unavailable" };
  }
  if (result.code === 1 && !parsed.data.loggedIn) {
    return { status: "signed-out" };
  }
  return { status: result.code === 0 && parsed.data.loggedIn ? "signed-in-unverified" : "unavailable" };
}

function resolveClaudeProfile(settings: ProfileSettings) {
  return resolveProfile("claude", settings, { extraDirectories: [win32.join(homedir(), ".local", "bin")] });
}

function checkClaudeVersion(profile: LocalProfile, signal: AbortSignal, run: typeof runProcess) {
  return checkCliVersion(
    profile.executable,
    { variable: "CLAUDE_CONFIG_DIR", directory: profile.directory },
    signal,
    run,
    versionPattern,
    minimumVersion
  );
}

export async function canAccessClaude(settings: ProfileSettings, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return false;
  const resolution = await resolveClaudeProfile(settings);
  if (signal.aborted || resolution.kind !== "resolved") return false;
  return (await checkClaudeVersion(resolution.profile, signal, runProcess)) === null && !signal.aborted;
}

export async function checkClaudeReadiness(settings: ProfileSettings, signal: AbortSignal): Promise<ProbeResult> {
  if (signal.aborted) {
    return withUnsupportedUsage({ status: "canceled", reason: "canceled" });
  }

  const resolution = await resolveClaudeProfile(settings);
  if (resolution.kind !== "resolved") {
    return withUnsupportedUsage({ status: resolution.kind });
  }
  return probeClaudeProfile(resolution.profile, signal);
}

export async function probeClaudeProfile(
  profile: LocalProfile,
  signal: AbortSignal,
  run: typeof runProcess = runProcess
): Promise<ProbeResult> {
  if (signal.aborted) {
    return withUnsupportedUsage({ status: "canceled", reason: "canceled" });
  }

  const version = await checkClaudeVersion(profile, signal, run);
  if (version) {
    return withUnsupportedUsage(version);
  }

  return withUnsupportedUsage(
    authStatus(
      await run({
        executable: profile.executable,
        args: ["auth", "status"],
        profile: { variable: "CLAUDE_CONFIG_DIR", directory: profile.directory },
        signal,
        timeoutMs: 5000
      }),
      profile.directory
    )
  );
}

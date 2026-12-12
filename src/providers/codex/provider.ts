import { join } from "node:path";

import { isWindows } from "std-env";

import { type LocalProfile, resolveProfile, runProcess } from "@/platform/process";
import { checkCliVersion } from "@/providers/cli";
import type { AuthorizeUsage, ProbeResult, ProfileSettings } from "@/providers/types";

import { readCodexAccount } from "./app-server";

const versionPattern = /^codex-cli (\d+)\.(\d+)\.(\d+)(\S*)$/;
const minimumVersion = [0, 174, 0] as const;

export async function checkCodexReadiness(
  settings: ProfileSettings,
  signal: AbortSignal,
  authorizeUsage?: AuthorizeUsage
): Promise<ProbeResult> {
  if (signal.aborted) {
    return { status: "canceled", reason: "canceled" };
  }

  const localAppData = isWindows ? process.env.LOCALAPPDATA : undefined;
  const extraDirectories = localAppData ? [join(localAppData, "Programs", "OpenAI", "Codex", "bin")] : [];
  const resolution = await resolveProfile("codex", settings, { extraDirectories });
  if (resolution.kind !== "resolved") {
    return { status: resolution.kind };
  }
  return probeCodexProfile(resolution.profile, signal, runProcess, authorizeUsage);
}

export async function probeCodexProfile(
  profile: LocalProfile,
  signal: AbortSignal,
  run: typeof runProcess = runProcess,
  authorizeUsage?: AuthorizeUsage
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

  return readCodexAccount(profile, signal, run, authorizeUsage);
}

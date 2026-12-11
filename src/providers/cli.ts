import { type ProcessResult, runProcess } from "@/platform/process";
import type { ProbeResult } from "@/providers/types";

type Version = readonly [number, number, number];
type ProcessFailure = Extract<ProcessResult, { kind: "failed" }>;

export function processFailure(result: ProcessFailure): ProbeResult {
  return { status: result.reason === "canceled" ? "canceled" : "unavailable", reason: result.reason };
}

function isSupportedVersion(output: string, pattern: RegExp, minimum: Version): boolean {
  const match = pattern.exec(output.trim());
  if (!match) {
    return false;
  }

  for (const [index, part] of minimum.entries()) {
    const versionPart = Number(match[index + 1]);
    if (versionPart !== part) {
      return versionPart > part;
    }
  }
  return match[4] === "";
}

export async function checkCliVersion(
  executable: string,
  profile: NonNullable<Parameters<typeof runProcess>[0]["profile"]>,
  signal: AbortSignal,
  run: typeof runProcess,
  pattern: RegExp,
  minimum: Version
): Promise<ProbeResult | null> {
  const version = await run({ executable, args: ["--version"], profile, signal, timeoutMs: 5000 });
  if (version.kind === "failed") {
    return processFailure(version);
  }
  return version.code === 0 && isSupportedVersion(version.stdout, pattern, minimum)
    ? null
    : { status: "cli-unsupported" };
}

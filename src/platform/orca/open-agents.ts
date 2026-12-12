import { dirname, isAbsolute, join } from "node:path";

import { runProcess } from "@/platform/process";

export async function openAgents(signal: AbortSignal): Promise<boolean> {
  const profile = process.env.ORCA_USER_DATA_PATH;
  if (process.platform !== "win32" || !profile || !isAbsolute(profile)) return false;

  const result = await runProcess({
    executable: join(dirname(process.execPath), "resources", "bin", "orca.exe"),
    args: ["plugin", "open", "local.warmup", "--panel", "agents", "--environment", "local", "--json"],
    environment: { ORCA_USER_DATA_PATH: profile },
    profile: null,
    timeoutMs: 12_000,
    captureStdout: false,
    signal
  });
  return result.kind === "exited" && result.code === 0;
}

import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { runProcess } from "@/platform/process";

export function installedPluginKey(profile: string, moduleDirectory: string): string | null {
  const path = relative(join(profile, "plugins"), moduleDirectory);
  const [key, contentHash, source, ...nested] = path.split(sep);
  if (isAbsolute(path) || key === "..") return "local.warmup";

  // Orca installs under plugins/<publisher>.<id>/<content hash>. The worker API has no self key.
  return source === "src" &&
    nested.length === 0 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*\.warmup$/.test(key) &&
    /^[a-f0-9]{64}$/.test(contentHash)
    ? key
    : null;
}

export async function openAgents(signal: AbortSignal): Promise<boolean> {
  const profile = process.env.ORCA_USER_DATA_PATH;
  if (process.platform !== "win32" || !profile || !isAbsolute(profile)) return false;

  const pluginKey = installedPluginKey(profile, dirname(fileURLToPath(import.meta.url)));
  if (!pluginKey) return false;

  const result = await runProcess({
    executable: join(dirname(process.execPath), "resources", "bin", "orca.exe"),
    args: ["plugin", "open", pluginKey, "--panel", "agents", "--environment", "local", "--json"],
    environment: { ORCA_USER_DATA_PATH: profile },
    profile: null,
    timeoutMs: 12_000,
    captureStdout: false,
    signal
  });
  return result.kind === "exited" && result.code === 0;
}

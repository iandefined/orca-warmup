import { realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, posix, relative, sep, win32 } from "node:path";
import { fileURLToPath } from "node:url";

import { platform } from "std-env";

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

export function bundledOrcaCli(hostPlatform: string, executable: string): string | null {
  if (hostPlatform === "win32") return win32.join(win32.dirname(executable), "resources", "bin", "orca.exe");
  if (hostPlatform === "darwin") return posix.join(posix.dirname(executable), "..", "Resources", "bin", "orca");
  if (hostPlatform === "linux") return posix.join(posix.dirname(executable), "resources", "bin", "orca-ide");
  return null;
}

export async function openAgents(signal: AbortSignal): Promise<boolean> {
  const profile = process.env.ORCA_USER_DATA_PATH;
  if (!profile || !isAbsolute(profile)) return false;
  const executable = bundledOrcaCli(platform, process.execPath);
  if (!executable) return false;

  const installedProfile = await realpath(profile).catch(() => profile);
  const pluginKey = installedPluginKey(installedProfile, dirname(fileURLToPath(import.meta.url)));
  if (!pluginKey) return false;

  const result = await runProcess({
    executable,
    args: ["plugin", "open", pluginKey, "--panel", "agents", "--environment", "local", "--json"],
    environment: { ORCA_USER_DATA_PATH: profile },
    profile: null,
    timeoutMs: 12_000,
    captureStdout: false,
    signal
  });
  return result.kind === "exited" && result.code === 0;
}

import { access, constants, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, extname, isAbsolute, join } from "node:path";

import { isLinux, isMacOS, isWindows } from "std-env";
import { z } from "zod";

type ProfileSettingsLike = { directory: string; executable: string };
export type LocalProfile = { directory: string; executable: string };
type ProfileResolution =
  | { kind: "resolved"; profile: LocalProfile }
  | { kind: "profile-unavailable" | "cli-missing" | "cli-unsupported" };

const localPath = isWindows ? z.string().regex(/^[a-z]:[/\\]/i) : z.string().refine(isAbsolute);
const executableNameSchema = z.string().regex(/^[\w.-]+$/);

function executablePath(path: string): boolean {
  return localPath.safeParse(path).success && (!isWindows || extname(path).toLowerCase() === ".exe");
}

async function resolvePath(path: string, kind: "directory" | "file"): Promise<string | null> {
  if (!localPath.safeParse(path).success) {
    return null;
  }

  try {
    const resolved = await realpath(path);
    if (!localPath.safeParse(resolved).success) {
      return null;
    }

    const info = await stat(resolved);
    if (kind === "directory") return info.isDirectory() ? resolved : null;
    if (!info.isFile()) return null;
    if (!isWindows) await access(resolved, constants.X_OK);
    return resolved;
  } catch {
    return null;
  }
}

async function findExecutable(executableName: string, extraDirectories: readonly string[]): Promise<string | null> {
  const directories = [
    ...(process.env.PATH ?? "").split(delimiter),
    ...extraDirectories,
    join(homedir(), ".local", "bin")
  ];
  if (isMacOS) directories.push("/opt/homebrew/bin", "/usr/local/bin");
  if (isLinux) directories.push("/usr/local/bin");
  const name = isWindows ? `${executableName}.exe` : executableName;

  for (const entry of directories) {
    const directory = entry.trim().replace(/^"(.*)"$/, "$1");
    if (localPath.safeParse(directory).success) {
      const executable = await resolvePath(join(directory, name), "file");
      if (executable && executablePath(executable)) {
        return executable;
      }
    }
  }

  return null;
}

export async function resolveProfile(
  executableName: string,
  settings: ProfileSettingsLike,
  options: { extraDirectories?: readonly string[] } = {}
): Promise<ProfileResolution> {
  if (!executableNameSchema.safeParse(executableName).success) {
    return { kind: "cli-unsupported" };
  }

  const directory = await resolvePath(settings.directory, "directory");
  if (!directory) {
    return { kind: "profile-unavailable" };
  }

  if (settings.executable && !executablePath(settings.executable)) {
    return { kind: "cli-unsupported" };
  }

  const executable = settings.executable
    ? await resolvePath(settings.executable, "file")
    : await findExecutable(executableName, options.extraDirectories ?? []);
  if (!executable) {
    return { kind: "cli-missing" };
  }
  if (!executablePath(executable)) {
    return { kind: "cli-unsupported" };
  }

  return { kind: "resolved", profile: { directory, executable } };
}

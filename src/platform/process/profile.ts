import { realpath, stat } from "node:fs/promises";
import { win32 } from "node:path";

import { z } from "zod";

type ProfileSettingsLike = { directory: string; executable: string };
export type LocalProfile = { directory: string; executable: string };
type ProfileResolution =
  | { kind: "resolved"; profile: LocalProfile }
  | { kind: "profile-unavailable" | "cli-missing" | "cli-unsupported" };

const localPath = z.string().regex(/^[a-z]:[/\\]/i);
const executableNameSchema = z.string().regex(/^[\w.-]+$/);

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
    const matches = kind === "directory" ? info.isDirectory() : info.isFile();
    return matches ? resolved : null;
  } catch {
    return null;
  }
}

async function findExecutable(executableName: string, extraDirectories: readonly string[]): Promise<string | null> {
  const directories = [...(process.env.PATH ?? "").split(";"), ...extraDirectories];

  for (const entry of directories) {
    const directory = entry.trim().replace(/^"(.*)"$/, "$1");
    if (localPath.safeParse(directory).success) {
      const executable = await resolvePath(win32.join(directory, `${executableName}.exe`), "file");
      if (executable && win32.extname(executable).toLowerCase() === ".exe") {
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

  if (
    settings.executable &&
    (!localPath.safeParse(settings.executable).success || win32.extname(settings.executable).toLowerCase() !== ".exe")
  ) {
    return { kind: "cli-unsupported" };
  }

  const executable = settings.executable
    ? await resolvePath(settings.executable, "file")
    : await findExecutable(executableName, options.extraDirectories ?? []);
  if (!executable) {
    return { kind: "cli-missing" };
  }
  if (win32.extname(executable).toLowerCase() !== ".exe") {
    return { kind: "cli-unsupported" };
  }

  return { kind: "resolved", profile: { directory, executable } };
}

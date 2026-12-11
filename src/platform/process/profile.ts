import { realpath, stat } from "node:fs/promises";
import { win32 } from "node:path";

type ProfileSettingsLike = { directory: string; executable: string };
type LocalProfile = { directory: string; executable: string };
type ProfileResolution =
  | { kind: "resolved"; profile: LocalProfile }
  | { kind: "profile-unavailable" | "cli-missing" | "cli-unsupported" };

function isLocalPath(path: string): boolean {
  return /^[a-z]:[/\\]/i.test(path);
}

async function resolvePath(path: string, kind: "directory" | "file"): Promise<string | null> {
  if (!isLocalPath(path)) {
    return null;
  }

  try {
    const resolved = await realpath(path);
    if (!isLocalPath(resolved)) {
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
    if (isLocalPath(directory)) {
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
  if (!/^[\w.-]+$/.test(executableName)) {
    return { kind: "cli-unsupported" };
  }

  const directory = await resolvePath(settings.directory, "directory");
  if (!directory) {
    return { kind: "profile-unavailable" };
  }

  if (
    settings.executable &&
    (!isLocalPath(settings.executable) || win32.extname(settings.executable).toLowerCase() !== ".exe")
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

export type { LocalProfile, ProfileResolution };

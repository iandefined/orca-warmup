import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { isWindows } from "std-env";
import { expect, test, vi } from "vite-plus/test";

import { resolveProfile } from "@/platform/process";

test("looks up the native CLI on PATH before trying the default user install directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "warmup-profile-"));
  const directory = join(root, ".codex");
  const bin = join(root, "path-bin");
  const userBin = join(root, ".local", "bin");
  const name = isWindows ? "codex.exe" : "codex";
  const executable = join(bin, name);
  const userExecutable = join(userBin, name);
  try {
    await Promise.all([mkdir(directory), mkdir(bin), mkdir(userBin, { recursive: true })]);
    await Promise.all([writeFile(executable, "", { mode: 0o700 }), writeFile(userExecutable, "", { mode: 0o700 })]);
    vi.stubEnv("PATH", ["relative-bin", bin].join(delimiter));
    vi.stubEnv(isWindows ? "USERPROFILE" : "HOME", root);
    const realDirectory = await realpath(directory);
    await expect(resolveProfile("codex", { directory, executable: "" })).resolves.toEqual({
      kind: "resolved",
      profile: { directory: realDirectory, executable: await realpath(executable) }
    });
    vi.stubEnv("PATH", "relative-bin");
    await expect(resolveProfile("codex", { directory, executable: "" })).resolves.toEqual({
      kind: "resolved",
      profile: { directory: realDirectory, executable: await realpath(userExecutable) }
    });
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

test.skipIf(isWindows)("skips nonexecutable files and follows POSIX install symlinks", async () => {
  const root = await mkdtemp(join(tmpdir(), "warmup-profile-"));
  const first = join(root, "first");
  const second = join(root, "second");
  const target = join(root, "claude-native");
  try {
    await Promise.all([mkdir(first), mkdir(second), writeFile(target, "", { mode: 0o700 })]);
    await Promise.all([writeFile(join(first, "claude"), "", { mode: 0o600 }), symlink(target, join(second, "claude"))]);
    vi.stubEnv("PATH", [first, second].join(delimiter));
    await expect(resolveProfile("claude", { directory: root, executable: "" })).resolves.toEqual({
      kind: "resolved",
      profile: { directory: await realpath(root), executable: await realpath(target) }
    });
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

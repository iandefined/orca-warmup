import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { StringDecoder } from "node:string_decoder";

type FailureReason = "launch" | "timeout" | "output-limit" | "protocol" | "canceled";

type ProcessOptions = {
  executable: string;
  args: readonly string[];
  profile: { variable: "CODEX_HOME" | "CLAUDE_CONFIG_DIR"; directory: string } | null;
  signal: AbortSignal;
  timeoutMs: number;
  initialInput?: string;
  exchange?: (line: string, send: (data: string) => void) => boolean | void;
};

export type ProcessResult =
  | { kind: "exited"; code: number; stdout: string }
  | { kind: "failed"; reason: FailureReason };

const maxOutputBytes = 1024 * 1024;
const maxInputBytes = 128 * 1024;
const terminateTimeoutMs = 1000;

const allowedEnvironment = [
  "ALLUSERSPROFILE",
  "APPDATA",
  "COMMONPROGRAMFILES",
  "COMMONPROGRAMFILES(X86)",
  "COMMONPROGRAMW6432",
  "COMSPEC",
  "HOME",
  "HOMEDRIVE",
  "HOMEPATH",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "LOCALAPPDATA",
  "OS",
  "PATH",
  "PATHEXT",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMW6432",
  "SYSTEMDRIVE",
  "SYSTEMROOT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "USERNAME",
  "USERPROFILE",
  "WINDIR"
];

function isFullPath(path: string): boolean {
  return isAbsolute(path) && (process.platform !== "win32" || /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path));
}

function childEnvironment(profile: ProcessOptions["profile"]): NodeJS.ProcessEnv {
  const names = new Map(Object.keys(process.env).map((name) => [name.toUpperCase(), name]));
  const env: NodeJS.ProcessEnv = {};
  for (const key of allowedEnvironment) {
    const name = process.platform === "win32" ? names.get(key) : key;
    if (name !== undefined && process.env[name] !== undefined) env[key] = process.env[name];
  }
  if (profile) env[profile.variable] = profile.directory;
  return env;
}

function killDirectly(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    child.kill("SIGKILL");
  } catch {
    // The process can exit before termination reaches it.
  }
}

async function terminate(child: ChildProcess, env: NodeJS.ProcessEnv): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  const systemRoot = env.SYSTEMROOT ?? env.WINDIR;
  if (process.platform === "win32" && systemRoot && isFullPath(systemRoot)) {
    try {
      const taskkill = spawn(join(systemRoot, "System32", "taskkill.exe"), ["/pid", String(child.pid), "/t", "/f"], {
        cwd: systemRoot,
        env: { SYSTEMROOT: systemRoot },
        shell: false,
        stdio: "ignore",
        windowsHide: true
      });
      const terminated = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          killDirectly(taskkill);
          taskkill.unref();
          resolve(false);
        }, terminateTimeoutMs);
        taskkill.once("error", () => {
          clearTimeout(timer);
          resolve(false);
        });
        taskkill.once("close", (code) => {
          clearTimeout(timer);
          resolve(code === 0);
        });
      });
      if (terminated) return;
    } catch {
      // Fall back to terminating the direct child if taskkill could not start.
    }
  }
  killDirectly(child);
}

function runInDirectory(options: ProcessOptions, cwd: string): Promise<ProcessResult> {
  const env = childEnvironment(options.profile);
  const child = spawn(options.executable, options.args, { cwd, env, shell: false, windowsHide: true });
  return new Promise<ProcessResult>((resolve) => {
    const stdout: Buffer[] = [];
    const decoder = new StringDecoder("utf8");
    const exchange = options.exchange;
    let pendingLine = "";
    let exchanging = exchange !== undefined;
    let inputBytes = 0;
    let outputBytes = 0;
    let failed = false;

    const finish = (result: ProcessResult) => {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", abort);
      resolve(result);
    };

    const fail = (reason: FailureReason) => {
      if (failed) return;
      failed = true;
      void terminate(child, env).then(() => {
        child.stdin.destroy();
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
        finish({ kind: "failed", reason });
      });
    };

    const abort = () => fail("canceled");
    const timer = setTimeout(() => fail("timeout"), options.timeoutMs);
    options.signal.addEventListener("abort", abort, { once: true });

    const send = (data: string) => {
      if (failed || child.stdin.destroyed || child.stdin.writableEnded) return;
      inputBytes += Buffer.byteLength(data);
      if (inputBytes > maxInputBytes) {
        fail("protocol");
        return;
      }
      child.stdin.write(data, "utf8");
    };

    const receiveLine = (line: string) => {
      try {
        if (exchange?.(line.endsWith("\r") ? line.slice(0, -1) : line, send) === true) {
          exchanging = false;
          if (!child.stdin.destroyed) child.stdin.end();
        }
      } catch {
        fail("protocol");
      }
    };

    const readOutput = (chunk: Buffer) => {
      if (failed) return false;
      outputBytes += chunk.length;
      if (outputBytes <= maxOutputBytes) return true;
      fail("output-limit");
      return false;
    };

    child.once("spawn", () => {
      if (failed) return;
      if (options.initialInput !== undefined) send(options.initialInput);
      if (!exchanging && !failed) child.stdin.end();
    });
    child.once("error", () => fail("launch"));
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE" && error.code !== "ERR_STREAM_DESTROYED") fail("protocol");
    });
    child.stdout.on("error", () => fail("protocol"));
    child.stderr.on("error", () => fail("protocol"));
    child.stdout.on("data", (chunk: Buffer) => {
      if (!readOutput(chunk)) return;
      stdout.push(chunk);
      if (!exchanging) return;

      pendingLine += decoder.write(chunk);
      let newline = pendingLine.indexOf("\n");
      while (exchanging && !failed && newline !== -1) {
        const line = pendingLine.slice(0, newline);
        pendingLine = pendingLine.slice(newline + 1);
        receiveLine(line);
        newline = pendingLine.indexOf("\n");
      }
    });
    child.stderr.on("data", readOutput);
    child.once("close", (code) => {
      if (failed) return;
      if (code === null) {
        finish({ kind: "failed", reason: "launch" });
        return;
      }
      if (exchanging) {
        pendingLine += decoder.end();
        if (pendingLine.length > 0) receiveLine(pendingLine);
      }
      if (!failed) finish({ kind: "exited", code, stdout: Buffer.concat(stdout).toString("utf8") });
    });
    if (options.signal.aborted) abort();
  });
}

export async function runProcess(options: ProcessOptions): Promise<ProcessResult> {
  if (options.signal.aborted) return { kind: "failed", reason: "canceled" };
  if (
    !isFullPath(options.executable) ||
    (process.platform === "win32" && !options.executable.toLowerCase().endsWith(".exe")) ||
    (options.profile && !isFullPath(options.profile.directory)) ||
    !Number.isFinite(options.timeoutMs) ||
    options.timeoutMs <= 0 ||
    options.timeoutMs > 2_147_483_647
  ) {
    return { kind: "failed", reason: "launch" };
  }
  const tempRoot = tmpdir();
  if (!isFullPath(tempRoot)) return { kind: "failed", reason: "launch" };

  let cwd: string;
  try {
    cwd = await mkdtemp(join(tempRoot, "orca-warmup-"));
  } catch {
    return { kind: "failed", reason: "launch" };
  }

  try {
    if (options.signal.aborted) return { kind: "failed", reason: "canceled" };
    return await runInDirectory(options, cwd);
  } catch {
    return { kind: "failed", reason: "launch" };
  } finally {
    try {
      await rm(cwd, { recursive: true, force: true, maxRetries: 1, retryDelay: 50 });
    } catch {
      // Windows can briefly hold a handle to the disposable directory after exit.
    }
  }
}

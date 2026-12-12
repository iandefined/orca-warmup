import { spawn } from "node:child_process";
import { once } from "node:events";
import { stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";

import { expect, test, vi } from "vite-plus/test";

import { runProcess } from "@/platform/process";

function runFixture(script: string, overrides: Partial<Parameters<typeof runProcess>[0]> = {}) {
  return runProcess({
    executable: process.execPath,
    args: ["-e", script],
    profile: null,
    signal: new AbortController().signal,
    timeoutMs: 5000,
    ...overrides
  });
}

test("uses a disposable working directory, structured arguments, and an explicit profile environment", async () => {
  const script = `
    console.log(process.cwd());
    console.log(JSON.stringify({
      args: process.argv.slice(1),
      pathPresent: Object.hasOwn(process.env, "PATH"),
      selectedProfile: process.env.CODEX_HOME,
      overridesPresent: ["OPENAI_API_KEY", "ANTHROPIC_BASE_URL", "CLAUDE_CONFIG_DIR"].some((name) => Object.hasOwn(process.env, name))
    }));
    process.stderr.write("stderr-only marker");
  `;
  const args = ['spaces and "quotes"', "& | < > ^ % !", "trailing\\"];
  const directory = join(process.cwd(), "inert-profile-path");
  for (const key of ["OPENAI_API_KEY", "ANTHROPIC_BASE_URL", "CODEX_HOME", "CLAUDE_CONFIG_DIR"]) {
    vi.stubEnv(key, "inert-marker");
  }
  try {
    const result = await runFixture(script, {
      args: ["-e", script, "--", ...args],
      profile: { variable: "CODEX_HOME", directory }
    });
    expect(result.kind).toBe("exited");
    if (result.kind !== "exited") return;
    expect(result.code).toBe(0);
    const [cwd, output] = result.stdout.trimEnd().split("\n");
    expect(output).toBe(
      JSON.stringify({ args, pathPresent: true, selectedProfile: directory, overridesPresent: false })
    );
    if (!cwd) throw new Error("The fixture did not report its working directory.");
    expect(isAbsolute(cwd)).toBe(true);
    expect(cwd).not.toBe(process.cwd());
    await expect(stat(cwd)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    vi.unstubAllEnvs();
  }
});

test("exchanges UTF-8 lines and closes stdin without retaining stdout when requested", async () => {
  const script = `
    const input = require("node:readline").createInterface({ input: process.stdin });
    input.on("line", (line) => {
      if (line === "initialize") {
        const response = Buffer.from("ready €\\r\\n");
        process.stdout.write(response.subarray(0, 7));
        setTimeout(() => process.stdout.write(response.subarray(7)), 25);
      } else {
        console.log(line);
      }
    });
    input.on("close", () => process.stdout.write("finished"));
  `;
  const received: string[] = [];
  const result = await runFixture(script, {
    captureStdout: false,
    initialInput: "initialize\n",
    exchange(line, send) {
      received.push(line);
      if (line === "ready €") send("confirm\n");
      return line === "confirm";
    }
  });
  expect(received).toEqual(["ready €", "confirm"]);
  expect(result).toEqual({ kind: "exited", code: 0, stdout: "" });
});

test("delivers a trailing stdout line before reporting exit", async () => {
  const receive = vi.fn();
  const result = await runFixture('process.stdout.write("final line")', { exchange: receive });
  expect(receive).toHaveBeenCalledExactlyOnceWith("final line", expect.any(Function));
  expect(result).toEqual({ kind: "exited", code: 0, stdout: "final line" });
});

test("reports launch failure for a missing native executable", async () => {
  const executable = join(process.execPath, "missing.exe");
  await expect(runFixture("", { executable })).resolves.toEqual({ kind: "failed", reason: "launch" });
});

test("bounds combined stdout and stderr", async () => {
  const result = await runFixture(
    "process.stdout.write(Buffer.alloc(600_000)); process.stderr.write(Buffer.alloc(600_000));"
  );
  expect(result).toEqual({ kind: "failed", reason: "output-limit" });
});

test("reports protocol failure for oversized input or a rejected stdout line", async () => {
  const script = 'console.log("ready"); setInterval(() => {}, 1000)';
  await expect(runFixture(script, { initialInput: "a".repeat(200_000) })).resolves.toEqual({
    kind: "failed",
    reason: "protocol"
  });
  await expect(
    runFixture(script, {
      exchange() {
        throw new Error("invalid response");
      }
    })
  ).resolves.toEqual({
    kind: "failed",
    reason: "protocol"
  });
});

test("times out a process that does not exit", async () => {
  const result = await runFixture("setInterval(() => {}, 1000)", { timeoutMs: 100 });
  expect(result).toEqual({ kind: "failed", reason: "timeout" });
});

const detachedDescendant = `
    const descendant = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
      detached: true,
      stdio: "ignore",
      windowsHide: true
    });
    descendant.unref();
    descendant.once("spawn", () => console.log(descendant.pid));
`;

async function expectGone(pid: number | undefined): Promise<void> {
  if (!pid || !Number.isInteger(pid)) throw new Error("The fixture did not report a descendant PID.");
  await expect
    .poll(
      () => {
        try {
          process.kill(pid, 0);
          return true;
        } catch (error) {
          if (error instanceof Error && "code" in error && error.code === "ESRCH") return false;
          throw error;
        }
      },
      { timeout: 1000 }
    )
    .toBe(false);
}

function stopFixture(pid: number | undefined): void {
  if (!pid || !Number.isInteger(pid)) return;
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // The descendant can exit before the fixture ends.
  }
}

test.skipIf(process.platform !== "win32")("cancellation terminates a detached Windows descendant", async () => {
  const controller = new AbortController();
  let descendantPid: number | undefined;
  try {
    const result = await runFixture(detachedDescendant + "\nsetInterval(() => {}, 1000);", {
      signal: controller.signal,
      exchange(line) {
        descendantPid = Number(line);
        controller.abort();
      }
    });
    expect(result).toEqual({ kind: "failed", reason: "canceled" });
    await expectGone(descendantPid);
    descendantPid = undefined;
  } finally {
    stopFixture(descendantPid);
  }
});

test.skipIf(process.platform !== "win32")("reaps a detached descendant after the CLI exits normally", async () => {
  let descendantPid: number | undefined;
  try {
    const result = await runFixture(detachedDescendant + "\nprocess.exitCode = 23;", {
      exchange(line) {
        descendantPid = Number(line);
      }
    });
    expect(result).toEqual({ kind: "exited", code: 23, stdout: `${descendantPid}\n` });
    await expectGone(descendantPid);
    descendantPid = undefined;
  } finally {
    stopFixture(descendantPid);
  }
});

test.skipIf(process.platform !== "win32")("reaps the Windows process tree if the owning worker dies", async () => {
  const workerScript = `
    const { runProcess } = await import(process.argv[1]);
    await runProcess({
      executable: process.execPath,
      args: ["-e", process.argv[2]],
      profile: null,
      signal: new AbortController().signal,
      timeoutMs: 10000,
      exchange(line) { console.log(line); }
    });
  `;
  const module = new URL("../index.ts", import.meta.url).href;
  const args = [
    "--input-type=module",
    "-e",
    workerScript,
    module,
    detachedDescendant + "\nsetInterval(() => {}, 1000);"
  ];
  const worker = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  const lines = createInterface({ input: worker.stdout });
  let descendantPid: number | undefined;
  try {
    const [line] = await once(lines, "line", { signal: AbortSignal.timeout(3000) });
    descendantPid = Number(line);
    const exited = once(worker, "exit", { signal: AbortSignal.timeout(1000) });
    expect(worker.kill("SIGKILL")).toBe(true);
    await exited;
    await expectGone(descendantPid);
    descendantPid = undefined;
  } finally {
    lines.close();
    if (worker.exitCode === null && worker.signalCode === null) worker.kill("SIGKILL");
    stopFixture(descendantPid);
  }
});

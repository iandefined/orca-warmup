import { stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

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

test("supports initialization, UTF-8 line exchange, and explicit stdin closure", async () => {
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
    initialInput: "initialize\n",
    exchange(line, send) {
      received.push(line);
      if (line === "ready €") send("confirm\n");
      return line === "confirm";
    }
  });
  expect(received).toEqual(["ready €", "confirm"]);
  expect(result).toEqual({ kind: "exited", code: 0, stdout: "ready €\r\nconfirm\nfinished" });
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

test.skipIf(process.platform !== "win32")("cancellation terminates a spawned Windows descendant", async () => {
  const controller = new AbortController();
  let descendantPid: number | undefined;
  const script = `
    const descendant = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
      stdio: "ignore",
      windowsHide: true
    });
    descendant.once("spawn", () => console.log(descendant.pid));
  `;
  try {
    const result = await runFixture(script, {
      signal: controller.signal,
      exchange(line) {
        descendantPid = Number(line);
        controller.abort();
      }
    });
    expect(result).toEqual({ kind: "failed", reason: "canceled" });
    if (!descendantPid || !Number.isInteger(descendantPid))
      throw new Error("The fixture did not report a descendant PID.");
    const pid = descendantPid;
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
    descendantPid = undefined;
  } finally {
    if (descendantPid) {
      try {
        process.kill(descendantPid, "SIGKILL");
      } catch {
        // The descendant can already have exited by the time the fixture ends.
      }
    }
  }
});

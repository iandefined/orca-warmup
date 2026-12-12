import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") {
  if (process.argv[2] === "--if-windows") process.exit(0);
  throw new Error("Build the Warmup Windows launcher on Windows.");
}

const windowsDirectory = process.env.SystemRoot;
if (!windowsDirectory) throw new Error("Windows SystemRoot is unavailable.");

const compiler = ["Framework64", "Framework"]
  .map((framework) => join(windowsDirectory, "Microsoft.NET", framework, "v4.0.30319", "csc.exe"))
  .find((file) => existsSync(file));
if (!compiler) throw new Error("The Windows .NET Framework C# compiler is required to build Warmup.");

const source = fileURLToPath(new URL("./windows-launcher.cs", import.meta.url));
const output = fileURLToPath(new URL("./warmup-launcher.exe", import.meta.url));
const compiled = spawnSync(
  compiler,
  [
    "/nologo",
    "/noconfig",
    "/target:exe",
    "/platform:anycpu",
    "/optimize+",
    "/warnaserror+",
    `/reference:${join(dirname(compiler), "System.dll")}`,
    `/out:${output}`,
    source
  ],
  { stdio: "inherit", windowsHide: true }
);
if (compiled.error) throw compiled.error;
if (compiled.status !== 0) process.exitCode = compiled.status ?? 1;

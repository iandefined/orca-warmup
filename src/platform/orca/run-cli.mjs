import { spawnSync } from "node:child_process";

import { isLinux } from "std-env";

const executable = process.env.ORCA_CLI_COMMAND || (isLinux ? "orca-ide" : "orca");
const result = spawnSync(executable, process.argv.slice(2), { stdio: "inherit", windowsHide: true });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

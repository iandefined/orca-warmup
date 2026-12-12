import { a as _enum, c as int, d as object, f as record, i as warmUpInterval, l as literal, m as unknown, n as intervalSetting, o as array, p as string, r as providerSettings, s as boolean, t as warmUpIntervalSchema, u as number } from "./preferences-D90n_6IQ.mjs";
import { createHash, randomUUID } from "node:crypto";
import { delimiter, dirname, extname, isAbsolute, join, normalize, posix, relative, sep, win32 } from "node:path";
import { homedir, tmpdir } from "node:os";
import { access, constants, mkdtemp, realpath, rm, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
// \0rolldown/runtime.js
var __defProp = Object.defineProperty;
var __exportAll = (all, no_symbols) => {
	let target = {};
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!no_symbols) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return target;
};
// node_modules/.pnpm/std-env@4.3.0/node_modules/std-env/dist/index.mjs
const E = globalThis.process?.env || Object.create(null);
const I = globalThis.process || { env: E };
const O = void 0 !== I && I.env && I.env.NODE_ENV || void 0;
const t = I.platform || "";
I.stdout?.isTTY;
E.DEBUG;
"test" === O || E.TEST;
"production" === O || E.MODE;
"dev" === O || "development" === O || E.MODE;
const U = /^win/i.test(t);
const a = /^linux/i.test(t);
const B = /^darwin/i.test(t);
const d = (I.versions?.node || "").replace(/^v/, "") || null;
Number(d?.split(".")[0]);
const f = !!I?.versions?.node;
I?.versions?.nub;
const g = "Bun" in globalThis;
const Y = "Deno" in globalThis;
const p = "fastly" in globalThis;
const b = "Netlify" in globalThis;
const m = "EdgeRuntime" in globalThis;
const v = "Cloudflare-Workers" === globalThis.navigator?.userAgent;
const V = [
	[b, "netlify"],
	[m, "edge-light"],
	[v, "workerd"],
	[p, "fastly"],
	[Y, "deno"],
	[g, "bun"],
	[f, "node"]
];
(function() {
	const E = V.find((E) => E[0]);
	if (E) return { name: E[1] };
})()?.name;
// src/features/readiness/codex-binding.ts
const fingerprintSchema = string().regex(/^[a-f0-9]{64}$/);
const storedBindingSchema = object({
	selection: fingerprintSchema,
	directory: fingerprintSchema,
	identity: fingerprintSchema
}).nullable();
function fingerprint(value) {
	return createHash("sha256").update(value).digest("hex");
}
function matchesBinding(left, right) {
	return left.selection === right.selection && left.directory === right.directory && left.identity === right.identity;
}
function evidence(selection, directory, userId) {
	const normalizedSelection = normalize(selection);
	return {
		selection: fingerprint(U ? normalizedSelection.toLowerCase() : normalizedSelection),
		directory: fingerprint(directory),
		identity: fingerprint(userId)
	};
}
function requiresConfirmation(existing, binding) {
	return existing !== null && (existing.directory !== binding.directory || existing.identity !== binding.identity);
}
function createCodexBinding(store) {
	let candidate;
	async function usageAuthorization(selection, confirmationToken, signal) {
		const previous = storedBindingSchema.safeParse(await store.read(signal));
		return (directory, userId) => {
			if (signal.aborted || !previous.success) return false;
			const binding = evidence(selection, directory, userId);
			if (confirmationToken !== void 0) return candidate !== void 0 && candidate.token === confirmationToken && matchesBinding(candidate, binding);
			return !requiresConfirmation(previous.data, binding);
		};
	}
	async function check(selection, directory, userId, confirmationToken, signal) {
		const binding = evidence(selection, directory, userId);
		const existing = await store.read(signal);
		signal.throwIfAborted();
		const parsed = storedBindingSchema.safeParse(existing);
		if (!parsed.success) return "unavailable";
		const previous = parsed.data;
		if (previous && matchesBinding(previous, binding)) {
			candidate = void 0;
			return confirmationToken === void 0 ? "ready" : "canceled";
		}
		if (requiresConfirmation(previous, binding)) {
			if (!candidate || !matchesBinding(candidate, binding)) candidate = {
				...binding,
				token: randomUUID()
			};
			if (candidate.token !== confirmationToken) return "profile-changed";
		} else if (confirmationToken) return "canceled";
		signal.throwIfAborted();
		await store.write(binding, signal);
		candidate = void 0;
		return "ready";
	}
	return {
		check,
		usageAuthorization,
		get confirmationToken() {
			return candidate?.token;
		},
		clear() {
			candidate = void 0;
		}
	};
}
// src/features/readiness/coordinator.ts
const usageFreshnessMs = 6e5;
function unchecked(enabled, setup = false) {
	return {
		status: enabled ? "not-checked" : "disabled",
		checkedAt: null,
		setup
	};
}
function createReadiness(host, providers, profiles, enabled = {
	codex: true,
	claude: true
}) {
	const stop = new AbortController();
	const binding = createCodexBinding(host.codexBinding);
	const inFlight = /* @__PURE__ */ new Map();
	const state = {
		codex: unchecked(enabled.codex),
		claude: unchecked(enabled.claude)
	};
	let usageExpiry;
	function publish() {
		if (!stop.signal.aborted) host.publish({ ...state }, stop.signal);
	}
	function setProviderState(provider, next) {
		state[provider] = next;
		if (provider !== "codex") return;
		clearTimeout(usageExpiry);
		usageExpiry = void 0;
		if (next.status !== "ready" || next.usage?.status !== "fresh") return;
		const usage = next.usage;
		const remaining = Math.min(usageFreshnessMs, usage.observedAt + usageFreshnessMs - Date.now());
		const makeStale = () => {
			state.codex = {
				...next,
				usage: {
					...usage,
					status: "stale"
				}
			};
		};
		if (remaining <= 0) makeStale();
		else usageExpiry = setTimeout(() => {
			if (state.codex === next && !stop.signal.aborted) {
				makeStale();
				publish();
			}
		}, remaining);
	}
	async function finishCheck({ provider, confirmationToken }, signal, trigger, disabled) {
		const startedAt = Date.now();
		const profile = profiles[provider];
		let status;
		let reason;
		let usage;
		try {
			signal.throwIfAborted();
			const authorizeUsage = provider === "codex" ? await binding.usageAuthorization(profile.directory, confirmationToken, signal).catch(() => void 0) : void 0;
			signal.throwIfAborted();
			const result = await providers[provider](profile, signal, authorizeUsage);
			signal.throwIfAborted();
			if (result.status === "ready" && provider === "codex") {
				status = await binding.check(profile.directory, result.directory, result.userId, confirmationToken, signal);
				if (status === "ready") usage = result.usage ?? {
					status: "unknown",
					reason: "unavailable"
				};
			} else {
				status = result.status;
				reason = result.status === "ready" ? void 0 : result.reason;
				if (result.usage?.status === "unknown") usage = result.usage;
			}
		} catch {
			status = "unavailable";
			reason = signal.aborted ? "canceled" : "unexpected";
		}
		if (signal.aborted) {
			status = "canceled";
			usage = void 0;
		}
		const checkedAt = Date.now();
		host.log({
			event: "readiness.check",
			level: reason === "unexpected" ? "error" : status === "unavailable" ? "warn" : "info",
			provider,
			trigger,
			durationMs: checkedAt - startedAt,
			outcome: status,
			reason,
			usage: usage?.status,
			usageReason: usage?.status === "unknown" ? usage.reason : void 0
		});
		if (stop.signal.aborted || disabled.aborted) return;
		if (provider === "codex" && status !== "profile-changed" && status !== "canceled") binding.clear();
		const token = binding.confirmationToken;
		const setup = status === "ready" || status === "signed-in-unverified" || (status === "unavailable" || status === "canceled") && state[provider].setup;
		setProviderState(provider, status === "profile-changed" ? token ? {
			status,
			checkedAt,
			confirmationToken: token,
			setup: true
		} : {
			status: "unavailable",
			checkedAt,
			setup: state[provider].setup
		} : {
			status,
			checkedAt,
			setup,
			...usage ? { usage } : {}
		});
		publish();
		return status;
	}
	function check(input, requestSignal, trigger = "manual") {
		const { provider, confirmationToken } = input;
		if (requestSignal.aborted || stop.signal.aborted || state[provider].status === "disabled" || confirmationToken !== void 0 && (provider !== "codex" || confirmationToken !== binding.confirmationToken)) return Promise.resolve(void 0);
		const active = inFlight.get(provider);
		if (active) return active.signal.aborted || confirmationToken !== void 0 && confirmationToken !== active.confirmationToken ? active.done.then(() => check(input, requestSignal, trigger)) : active.done;
		const cancel = new AbortController();
		const signal = AbortSignal.any([
			stop.signal,
			requestSignal,
			cancel.signal
		]);
		setProviderState(provider, {
			status: "checking",
			checkedAt: null,
			setup: state[provider].setup
		});
		publish();
		const done = finishCheck(input, signal, trigger, cancel.signal).finally(() => inFlight.delete(provider));
		inFlight.set(provider, {
			signal,
			cancel,
			confirmationToken,
			done
		});
		return done;
	}
	return {
		check,
		setEnabled(provider, enabled) {
			const previous = state[provider];
			if (stop.signal.aborted || previous.status !== "disabled" === enabled) return false;
			if (!enabled) {
				inFlight.get(provider)?.cancel.abort();
				if (provider === "codex") binding.clear();
			}
			setProviderState(provider, unchecked(enabled, previous.setup));
			publish();
			return true;
		},
		async checkBoth(signal = stop.signal, trigger = "manual") {
			await Promise.all([check({ provider: "codex" }, signal, trigger), check({ provider: "claude" }, signal, trigger)]);
		},
		async confirmCodex(signal) {
			const token = binding.confirmationToken;
			if (!token) return false;
			return await check({
				provider: "codex",
				confirmationToken: token
			}, signal) === "ready";
		},
		read() {
			return { ...state };
		},
		async close() {
			stop.abort();
			clearTimeout(usageExpiry);
			await Promise.allSettled(Array.from(inFlight.values(), ({ done }) => done));
		}
	};
}
// src/features/readiness/default-profiles.ts
function defaultProfiles(home = homedir()) {
	return {
		codex: {
			directory: join(home, ".codex"),
			executable: ""
		},
		claude: {
			directory: join(home, ".claude"),
			executable: ""
		}
	};
}
// src/features/scheduling/provider-poller.ts
const minuteMs = 6e4;
function createProviderPoller(host) {
	const stop = new AbortController();
	let minutes = warmUpInterval.default;
	let timer;
	let settings;
	let activeCheck;
	function arm() {
		clearTimeout(timer);
		timer = setTimeout(tick, minutes * minuteMs);
	}
	async function check() {
		try {
			if (!stop.signal.aborted) await host.check(stop.signal);
		} catch {
			if (!stop.signal.aborted) host.log("check");
		}
	}
	function tick() {
		if (stop.signal.aborted) return;
		arm();
		activeCheck ??= Promise.resolve().then(check).finally(() => {
			activeCheck = void 0;
		});
	}
	async function readInterval(signal) {
		try {
			const value = await host.readInterval(signal);
			if (signal.aborted) return;
			const interval = warmUpIntervalSchema.safeParse(value ?? warmUpInterval.default);
			if (!interval.success) {
				host.log("settings");
				return;
			}
			if (interval.data === minutes) return;
			minutes = interval.data;
			arm();
		} catch {
			if (!signal.aborted) host.log("settings");
		}
	}
	function reload() {
		if (stop.signal.aborted) return;
		settings?.abort();
		settings = new AbortController();
		readInterval(settings.signal);
	}
	tick();
	reload();
	return {
		reload,
		async close() {
			stop.abort();
			settings?.abort();
			clearTimeout(timer);
			await activeCheck;
		}
	};
}
// src/platform/process/profile.ts
const localPath = U ? string().regex(/^[a-z]:[/\\]/i) : string().refine(isAbsolute);
const executableNameSchema = string().regex(/^[\w.-]+$/);
function executablePath(path) {
	return localPath.safeParse(path).success && (!U || extname(path).toLowerCase() === ".exe");
}
async function resolvePath(path, kind) {
	if (!localPath.safeParse(path).success) return null;
	try {
		const resolved = await realpath(path);
		if (!localPath.safeParse(resolved).success) return null;
		const info = await stat(resolved);
		if (kind === "directory") return info.isDirectory() ? resolved : null;
		if (!info.isFile()) return null;
		if (!U) await access(resolved, constants.X_OK);
		return resolved;
	} catch {
		return null;
	}
}
async function findExecutable(executableName, extraDirectories) {
	const directories = [
		...(process.env.PATH ?? "").split(delimiter),
		...extraDirectories,
		join(homedir(), ".local", "bin")
	];
	if (B) directories.push("/opt/homebrew/bin", "/usr/local/bin");
	if (a) directories.push("/usr/local/bin");
	const name = U ? `${executableName}.exe` : executableName;
	for (const entry of directories) {
		const directory = entry.trim().replace(/^"(.*)"$/, "$1");
		if (localPath.safeParse(directory).success) {
			const executable = await resolvePath(join(directory, name), "file");
			if (executable && executablePath(executable)) return executable;
		}
	}
	return null;
}
async function resolveProfile(executableName, settings, options = {}) {
	if (!executableNameSchema.safeParse(executableName).success) return { kind: "cli-unsupported" };
	const directory = await resolvePath(settings.directory, "directory");
	if (!directory) return { kind: "profile-unavailable" };
	if (settings.executable && !executablePath(settings.executable)) return { kind: "cli-unsupported" };
	const executable = settings.executable ? await resolvePath(settings.executable, "file") : await findExecutable(executableName, options.extraDirectories ?? []);
	if (!executable) return { kind: "cli-missing" };
	if (!executablePath(executable)) return { kind: "cli-unsupported" };
	return {
		kind: "resolved",
		profile: {
			directory,
			executable
		}
	};
}
// src/platform/process/process.ts
const maxOutputBytes = 1048576;
const maxInputBytes = 131072;
const terminateTimeoutMs = 1e3;
const launcherFailureCode = 2147483646;
const allowedEnvironment = [
	"ALLUSERSPROFILE",
	"APPDATA",
	"COMMONPROGRAMFILES",
	"COMMONPROGRAMFILES(X86)",
	"COMMONPROGRAMW6432",
	"COMSPEC",
	"DBUS_SESSION_BUS_ADDRESS",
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
	"WINDIR",
	"XDG_RUNTIME_DIR"
];
const absolutePath = string().refine(isAbsolute);
const fullPath = U ? absolutePath.regex(/^(?:[a-z]:[\\/]|[\\/]{2})/i) : absolutePath;
const launchOptions = object({
	executable: U ? fullPath.refine((path) => path.toLowerCase().endsWith(".exe")) : fullPath,
	profile: object({ directory: fullPath }).nullable(),
	timeoutMs: number().positive().max(2147483647)
});
function childEnvironment(profile) {
	const names = new Map(Object.keys(process.env).map((name) => [name.toUpperCase(), name]));
	const env = {};
	for (const key of allowedEnvironment) {
		const name = U ? names.get(key) : key;
		if (name !== void 0 && process.env[name] !== void 0) env[key] = process.env[name];
	}
	if (profile) env[profile.variable] = profile.directory;
	return env;
}
function killProcessGroup(pid) {
	try {
		return process.kill(-pid, "SIGKILL");
	} catch {
		return false;
	}
}
async function terminate(child) {
	const pid = child.pid;
	if (pid === void 0 || child.exitCode !== null || child.signalCode !== null) return;
	await new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			child.removeListener("exit", done);
			resolve();
		};
		const timer = setTimeout(done, terminateTimeoutMs);
		child.once("exit", done);
		try {
			if (!U && killProcessGroup(pid)) return;
			if (!child.kill("SIGKILL")) done();
		} catch {
			done();
		}
	});
}
function runInDirectory(options, cwd) {
	const env = {
		...childEnvironment(options.profile),
		...options.environment
	};
	const executable = U ? fileURLToPath(new URL("./warmup-launcher.exe", import.meta.url)) : options.executable;
	const args = U ? [
		String(process.pid),
		options.executable,
		...options.args
	] : options.args;
	const child = spawn(executable, args, {
		cwd,
		env,
		shell: false,
		windowsHide: true,
		detached: !U
	});
	return new Promise((resolve) => {
		const stdout = [];
		const decoder = new StringDecoder("utf8");
		const exchange = options.exchange;
		let pendingLine = "";
		let exchanging = exchange !== void 0;
		let inputBytes = 0;
		let outputBytes = 0;
		let failed = false;
		const finish = (result) => {
			clearTimeout(timer);
			options.signal.removeEventListener("abort", abort);
			resolve(result);
		};
		const fail = (reason) => {
			if (failed) return;
			failed = true;
			terminate(child).then(() => {
				child.stdin.destroy();
				child.stdout.destroy();
				child.stderr.destroy();
				child.unref();
				finish({
					kind: "failed",
					reason
				});
			});
		};
		const abort = () => fail("canceled");
		const timer = setTimeout(() => fail("timeout"), options.timeoutMs);
		options.signal.addEventListener("abort", abort, { once: true });
		const send = (data) => {
			if (failed || child.stdin.destroyed || child.stdin.writableEnded) return;
			inputBytes += Buffer.byteLength(data);
			if (inputBytes > maxInputBytes) {
				fail("protocol");
				return;
			}
			child.stdin.write(data, "utf8");
		};
		const receiveLine = (line) => {
			try {
				if (exchange?.(line.endsWith("\r") ? line.slice(0, -1) : line, send) === true) {
					exchanging = false;
					if (!child.stdin.destroyed) child.stdin.end();
				}
			} catch {
				fail("protocol");
			}
		};
		const readOutput = (chunk) => {
			if (failed) return false;
			outputBytes += chunk.length;
			if (outputBytes <= maxOutputBytes) return true;
			fail("output-limit");
			return false;
		};
		child.once("spawn", () => {
			if (failed) return;
			if (options.initialInput !== void 0) send(options.initialInput);
			if (!exchanging && !failed) child.stdin.end();
		});
		child.once("error", () => fail("launch"));
		child.stdin.on("error", (error) => {
			if (error.code !== "EPIPE" && error.code !== "ERR_STREAM_DESTROYED") fail("protocol");
		});
		child.stdout.on("error", () => fail("protocol"));
		child.stderr.on("error", () => fail("protocol"));
		child.stdout.on("data", (chunk) => {
			if (!readOutput(chunk)) return;
			if (options.captureStdout !== false) stdout.push(chunk);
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
		child.once("exit", () => {
			if (!U && !failed && child.pid !== void 0) killProcessGroup(child.pid);
		});
		child.once("close", (code) => {
			if (failed) return;
			if (code === null || U && code === launcherFailureCode) {
				finish({
					kind: "failed",
					reason: "launch"
				});
				return;
			}
			if (exchanging) {
				pendingLine += decoder.end();
				if (pendingLine.length > 0) receiveLine(pendingLine);
			}
			if (!failed) finish({
				kind: "exited",
				code,
				stdout: Buffer.concat(stdout).toString("utf8")
			});
		});
		if (options.signal.aborted) abort();
	});
}
async function runProcess(options) {
	if (options.signal.aborted) return {
		kind: "failed",
		reason: "canceled"
	};
	if (!launchOptions.safeParse(options).success) return {
		kind: "failed",
		reason: "launch"
	};
	const tempRoot = tmpdir();
	if (!fullPath.safeParse(tempRoot).success) return {
		kind: "failed",
		reason: "launch"
	};
	let cwd;
	try {
		cwd = await mkdtemp(join(tempRoot, "orca-warmup-"));
	} catch {
		return {
			kind: "failed",
			reason: "launch"
		};
	}
	try {
		if (options.signal.aborted) return {
			kind: "failed",
			reason: "canceled"
		};
		return await runInDirectory(options, cwd);
	} catch {
		return {
			kind: "failed",
			reason: "launch"
		};
	} finally {
		try {
			await rm(cwd, {
				recursive: true,
				force: true,
				maxRetries: 1,
				retryDelay: 50
			});
		} catch {}
	}
}
// src/platform/orca/open-agents.ts
function installedPluginKey(profile, moduleDirectory) {
	const path = relative(join(profile, "plugins"), moduleDirectory);
	const [key, contentHash, source, ...nested] = path.split(sep);
	if (isAbsolute(path) || key === "..") return "local.warmup";
	return source === "src" && nested.length === 0 && /^[a-z0-9]+(?:-[a-z0-9]+)*\.warmup$/.test(key) && /^[a-f0-9]{64}$/.test(contentHash) ? key : null;
}
function bundledOrcaCli(hostPlatform, executable) {
	if (hostPlatform === "win32") return win32.join(win32.dirname(executable), "resources", "bin", "orca.exe");
	if (hostPlatform === "darwin") return posix.join(posix.dirname(executable), "..", "Resources", "bin", "orca");
	if (hostPlatform === "linux") return posix.join(posix.dirname(executable), "resources", "bin", "orca-ide");
	return null;
}
async function openAgents(signal) {
	const profile = process.env.ORCA_USER_DATA_PATH;
	if (!profile || !isAbsolute(profile)) return false;
	const executable = bundledOrcaCli(t, process.execPath);
	if (!executable) return false;
	const pluginKey = installedPluginKey(await realpath(profile).catch(() => profile), dirname(fileURLToPath(import.meta.url)));
	if (!pluginKey) return false;
	const result = await runProcess({
		executable,
		args: [
			"plugin",
			"open",
			pluginKey,
			"--panel",
			"agents",
			"--environment",
			"local",
			"--json"
		],
		environment: { ORCA_USER_DATA_PATH: profile },
		profile: null,
		timeoutMs: 12e3,
		captureStdout: false,
		signal
	});
	return result.kind === "exited" && result.code === 0;
}
// src/platform/orca/preferences.ts
const providerPreferenceSchema = object({
	provider: _enum(["codex", "claude"]),
	enabled: boolean()
});
const enabledByDefault = boolean().catch(true);
function readProviderPreferences(settings) {
	return {
		codex: enabledByDefault.parse(settings[providerSettings.codex]),
		claude: enabledByDefault.parse(settings[providerSettings.claude])
	};
}
// src/platform/orca/status-bar.ts
const agentsTooltip = "Click to see provider usage and status.";
const statuses = {
	disabled: ["Disabled", "neutral"],
	"not-checked": ["Not checked", "neutral"],
	checking: ["Checking", "neutral"],
	"cli-missing": ["CLI missing", "warning"],
	"cli-unsupported": ["Update CLI", "warning"],
	"profile-unavailable": ["Profile unavailable", "warning"],
	"signed-out": ["Signed out", "warning"],
	"signed-in-unverified": ["Sign-in unverified", "neutral"],
	"profile-changed": ["Confirm sign-in", "warning"],
	ready: ["Ready", "success"],
	unavailable: ["Check unavailable", "warning"],
	canceled: ["Check canceled", "neutral"]
};
function formatAgents(state) {
	const codexEnabled = state.codex.status !== "disabled";
	const claudeEnabled = state.claude.status !== "disabled";
	const reading = state.codex.status === "ready" ? state.codex.usage : void 0;
	const fresh = reading?.status === "fresh" ? reading : void 0;
	const bucket = fresh?.buckets.find(({ id }) => id === "codex");
	const [codexLabel, codexTone] = fresh?.ordinaryUsageAllowed === false || bucket?.restricted === true ? ["Limited", "warning"] : statuses[state.codex.status];
	const [claudeLabel, claudeTone] = statuses[state.claude.status];
	const windows = [bucket?.primary, bucket?.secondary];
	return {
		codex: {
			enabled: codexEnabled,
			visible: codexEnabled && state.codex.setup,
			label: codexLabel,
			tone: codexTone,
			fiveHour: windows.find((window) => window?.durationMinutes === 300)?.usedPercent ?? null,
			weekly: windows.find((window) => window?.durationMinutes === 10080)?.usedPercent ?? null
		},
		claude: {
			enabled: claudeEnabled,
			visible: claudeEnabled && state.claude.setup,
			label: claudeLabel,
			tone: claudeTone,
			fiveHour: null,
			weekly: null
		}
	};
}
function formatWarmupStatus({ codex, claude }) {
	const visible = [["Codex", codex], ["Claude", claude]].filter(([, agent]) => agent.enabled && agent.visible);
	return {
		text: visible.map(([name, agent]) => `${name} ${agent.fiveHour === null ? "—" : `${Math.round(agent.fiveHour)}%`}`).join(" · ") || "Warmup",
		tooltip: agentsTooltip,
		tone: visible.some(([, agent]) => agent.tone === "warning") ? "warning" : "neutral"
	};
}
// src/platform/orca/worker.ts
const bindingKey = "codex.binding.v1";
function createOrcaReadinessHost(orca) {
	const host = {
		publish(state, signal) {
			const view = formatAgents(state);
			orca.panels.post("warmup.agentsChanged", view);
			orca.host.call("statusBar.update", {
				id: "readiness",
				...formatWarmupStatus(view)
			}, { signal }).catch(() => {
				if (!signal.aborted) orca.log(JSON.stringify({
					event: "status_bar.update",
					level: "warn",
					outcome: "unavailable"
				}));
			});
		},
		log(event) {
			orca.log(JSON.stringify(event));
		},
		codexBinding: {
			async read(signal) {
				const { value } = await orca.host.call("storage.get", { key: bindingKey }, { signal });
				return value;
			},
			async write(value, signal) {
				await orca.host.call("storage.set", {
					key: bindingKey,
					value
				}, { signal });
			}
		}
	};
	async function readInterval(signal) {
		const { settings } = await orca.host.call("settings.get", {}, { signal });
		return settings[intervalSetting];
	}
	async function readEnabled(signal) {
		const { settings } = await orca.host.call("settings.get", {}, { signal });
		return readProviderPreferences(settings);
	}
	function logProviderSettings() {
		orca.log(JSON.stringify({
			event: "providers.settings",
			level: "warn",
			outcome: "unavailable"
		}));
	}
	function logPolling(reason) {
		orca.log(JSON.stringify({
			event: "warmup.poll",
			level: "warn",
			outcome: "unavailable",
			reason
		}));
	}
	async function resetStatusBar() {
		const signal = AbortSignal.timeout(250);
		await orca.host.call("statusBar.update", {
			id: "readiness",
			text: "Warmup",
			tooltip: agentsTooltip,
			tone: "neutral"
		}, { signal }).catch(() => void 0);
	}
	function attach(readiness, reloadInterval, canAccessClaude) {
		let pending;
		const lifetime = new AbortController();
		function applyProvider(provider, enabled) {
			if (readiness.setEnabled(provider, enabled) && enabled) readiness.check({ provider }, lifetime.signal);
		}
		function refreshProviders() {
			pending?.abort();
			const current = new AbortController();
			pending = current;
			const signal = AbortSignal.any([
				current.signal,
				lifetime.signal,
				AbortSignal.timeout(3e3)
			]);
			readEnabled(signal).then((providers) => {
				if (signal.aborted) return;
				applyProvider("codex", providers.codex);
				applyProvider("claude", providers.claude);
			}, () => {
				if (!current.signal.aborted && !lifetime.signal.aborted) logProviderSettings();
			});
		}
		const settingsListener = orca.settings.onDidChange(({ key }) => {
			if (key === "codexIntervalMinutes") reloadInterval();
			if (key === providerSettings.codex || key === providerSettings.claude) refreshProviders();
		});
		refreshProviders();
		const snapshot = orca.panels.handle("warmup.agents", () => formatAgents(readiness.read()));
		const claudeAccess = orca.panels.handle("warmup.claudeAccess", (_input, { signal }) => canAccessClaude(AbortSignal.any([signal, lifetime.signal])));
		const panelCheck = orca.panels.handle("warmup.check", async (_input, { signal }) => {
			if (!signal.aborted) await readiness.checkBoth();
			const { codex, claude } = formatAgents(readiness.read());
			return { hasVisibleProvider: codex.visible || claude.visible };
		});
		const setProvider = orca.panels.handle("warmup.setProvider", async (input, { signal }) => {
			const preference = providerPreferenceSchema.safeParse(input);
			if (!preference.success) throw Object.assign(/* @__PURE__ */ new Error("Invalid provider setting."), { code: "invalid_params" });
			const { provider, enabled } = preference.data;
			await orca.host.call("settings.set", {
				key: providerSettings[provider],
				value: enabled
			}, { signal });
			pending?.abort();
			applyProvider(provider, enabled);
			refreshProviders();
			return null;
		});
		const open = orca.commands.register("warmup.open", async (_args, { signal }) => {
			if (!await openAgents(signal) && !signal.aborted) {
				orca.log(JSON.stringify({
					event: "agents.open",
					level: "warn",
					outcome: "unavailable"
				}));
				throw new Error("Could not open Warmup in this Orca window.");
			}
		});
		const check = orca.commands.register("warmup.check", (_args, { signal }) => readiness.checkBoth(signal));
		const confirm = orca.commands.register("warmup.confirmCodex", async (_args, { signal }) => {
			return await readiness.confirmCodex(signal) ? "Codex sign-in confirmed." : "Warmup could not confirm a pending Codex sign-in. Check Codex readiness again.";
		});
		return () => {
			lifetime.abort();
			settingsListener.dispose();
			snapshot.dispose();
			claudeAccess.dispose();
			panelCheck.dispose();
			setProvider.dispose();
			open.dispose();
			check.dispose();
			confirm.dispose();
		};
	}
	return {
		host,
		attach,
		readInterval,
		readEnabled,
		logPolling,
		logProviderSettings,
		resetStatusBar
	};
}
// src/providers/cli.ts
function processFailure(result) {
	return {
		status: result.reason === "canceled" ? "canceled" : "unavailable",
		reason: result.reason
	};
}
function supportsCliVersion(output, pattern, minimum) {
	const match = pattern.exec(output.trim());
	if (!match) return false;
	for (const [index, part] of minimum.entries()) {
		const versionPart = Number(match[index + 1]);
		if (versionPart !== part) return versionPart > part;
	}
	return match[4] === "";
}
async function checkCliVersion(executable, profile, signal, run, pattern, minimum) {
	const version = await run({
		executable,
		args: ["--version"],
		profile,
		signal,
		timeoutMs: 5e3
	});
	if (version.kind === "failed") return processFailure(version);
	return version.code === 0 && supportsCliVersion(version.stdout, pattern, minimum) ? null : { status: "cli-unsupported" };
}
// src/providers/claude/provider.ts
const authStatusSchema = object({
	loggedIn: boolean(),
	configDirectory: string()
});
const versionPattern$1 = /^(\d+)\.(\d+)\.(\d+)(\S*) \(Claude Code\)$/;
const minimumVersion$1 = [
	2,
	1,
	268
];
const unsupportedUsage = {
	status: "unknown",
	reason: "unsupported"
};
function withUnsupportedUsage(result) {
	return {
		...result,
		usage: unsupportedUsage
	};
}
function authStatus(result, directory) {
	if (result.kind === "failed") return processFailure(result);
	let response;
	try {
		response = JSON.parse(result.stdout);
	} catch {
		return { status: "unavailable" };
	}
	const parsed = authStatusSchema.safeParse(response);
	if (!parsed.success) return { status: "unavailable" };
	if (normalize(parsed.data.configDirectory) !== directory) return { status: "profile-unavailable" };
	if (result.code === 1 && !parsed.data.loggedIn) return { status: "signed-out" };
	return { status: result.code === 0 && parsed.data.loggedIn ? "signed-in-unverified" : "unavailable" };
}
function checkClaudeVersion(profile, signal, run) {
	return checkCliVersion(profile.executable, {
		variable: "CLAUDE_CONFIG_DIR",
		directory: profile.directory
	}, signal, run, versionPattern$1, minimumVersion$1);
}
async function canAccessClaude(settings, signal) {
	if (signal.aborted) return false;
	const resolution = await resolveProfile("claude", settings);
	if (signal.aborted || resolution.kind !== "resolved") return false;
	return await checkClaudeVersion(resolution.profile, signal, runProcess) === null && !signal.aborted;
}
async function checkClaudeReadiness(settings, signal) {
	if (signal.aborted) return withUnsupportedUsage({
		status: "canceled",
		reason: "canceled"
	});
	const resolution = await resolveProfile("claude", settings);
	if (resolution.kind !== "resolved") return withUnsupportedUsage({ status: resolution.kind });
	return probeClaudeProfile(resolution.profile, signal);
}
async function probeClaudeProfile(profile, signal, run = runProcess) {
	if (signal.aborted) return withUnsupportedUsage({
		status: "canceled",
		reason: "canceled"
	});
	const version = await checkClaudeVersion(profile, signal, run);
	if (version) return withUnsupportedUsage(version);
	return withUnsupportedUsage(authStatus(await run({
		executable: profile.executable,
		args: ["auth", "status"],
		profile: {
			variable: "CLAUDE_CONFIG_DIR",
			directory: profile.directory
		},
		signal,
		timeoutMs: 5e3
	}), profile.directory));
}
// src/providers/codex/usage.ts
const reachedType = _enum([
	"rate_limit_reached",
	"workspace_owner_credits_depleted",
	"workspace_member_credits_depleted",
	"workspace_owner_usage_limit_reached",
	"workspace_member_usage_limit_reached"
]);
const maxBuckets = 32;
const bucketIdSchema = string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/i);
const windowSchema = object({
	usedPercent: number().nonnegative().nullable().catch(null),
	windowDurationMins: int().positive().nullable().catch(null),
	resetsAt: int().nonnegative().max(864e10).nullable().catch(null)
});
const bucketSchema = object({
	limitId: unknown().optional(),
	limitName: string().trim().refine((name) => name.length > 0 && name.length <= 96 && !/[\p{Cc}\p{Cf}]/u.test(name)).nullable().catch(null),
	primary: unknown().optional(),
	secondary: unknown().optional(),
	spendControlReached: unknown().optional(),
	rateLimitReachedType: unknown().optional()
});
const usageResponseSchema = object({
	accountId: unknown().optional(),
	rateLimits: bucketSchema.nullable().catch(null),
	rateLimitsByLimitId: record(string(), unknown()).nullable().catch(null),
	ordinaryUsageAllowed: boolean().nullable().catch(null)
});
function readWindow(value) {
	const parsed = windowSchema.safeParse(value);
	if (!parsed.success) return null;
	const { usedPercent, windowDurationMins, resetsAt } = parsed.data;
	if (usedPercent === null && windowDurationMins === null && resetsAt === null) return null;
	return {
		usedPercent,
		durationMinutes: windowDurationMins,
		resetsAt: resetsAt === null ? null : resetsAt * 1e3
	};
}
function readBucket(id, value) {
	const parsedId = bucketIdSchema.safeParse(id);
	if (!parsedId.success) return null;
	const primary = readWindow(value.primary);
	const secondary = readWindow(value.secondary);
	const restricted = value.spendControlReached === true || reachedType.safeParse(value.rateLimitReachedType).success ? true : null;
	if (!primary && !secondary && restricted === null && value.primary !== null && value.secondary !== null) return null;
	return {
		id: parsedId.data,
		name: value.limitName,
		primary,
		secondary,
		restricted
	};
}
function readUsage(response, workspaceId, observedAt) {
	const parsedResponse = usageResponseSchema.safeParse(response);
	if (!parsedResponse.success) return {
		status: "unknown",
		reason: "unavailable"
	};
	const body = parsedResponse.data;
	if (body.accountId !== workspaceId) return {
		status: "unknown",
		reason: "identity-unverified"
	};
	const buckets = /* @__PURE__ */ new Map();
	const { rateLimits, rateLimitsByLimitId, ordinaryUsageAllowed } = body;
	if (rateLimits) {
		const legacy = readBucket(rateLimits.limitId ?? "codex", rateLimits);
		if (legacy) buckets.set(legacy.id, legacy);
	}
	if (rateLimitsByLimitId) for (const [id, rawValue] of Object.entries(rateLimitsByLimitId)) {
		if (buckets.size >= maxBuckets && id !== "codex" && !buckets.has(id)) continue;
		const raw = bucketSchema.safeParse(rawValue);
		if (!raw.success || raw.data.limitId != null && raw.data.limitId !== id) continue;
		const bucket = readBucket(id, raw.data);
		if (bucket) buckets.set(id, bucket);
	}
	if (buckets.size === 0 && ordinaryUsageAllowed === null) return {
		status: "unknown",
		reason: "unavailable"
	};
	const codex = buckets.get("codex");
	buckets.delete("codex");
	return {
		status: "fresh",
		source: "app-server",
		observedAt,
		ordinaryUsageAllowed,
		buckets: (codex ? [codex, ...buckets.values()] : [...buckets.values()]).slice(0, maxBuckets)
	};
}
// src/providers/codex/app-server.ts
const defaultChatgptOrigin = "https://chatgpt.com";
const usageUnavailable = {
	status: "unknown",
	reason: "unavailable"
};
const usageUnverified = {
	status: "unknown",
	reason: "identity-unverified"
};
const usageUnsupported = {
	status: "unknown",
	reason: "unsupported"
};
const objectSchema = record(string(), unknown());
const accountIdentifier = string().refine((id) => id.trim().length > 0);
const accountSnapshotSchema = object({
	requiresOpenaiAuth: boolean(),
	account: object({ type: string() }).nullable(),
	userId: accountIdentifier.nullable().catch(null)
});
const workspaceResponseSchema = object({ workspaceRouting: object({
	chatgptAccountId: accountIdentifier,
	backendOrigin: string(),
	accountRoutingOverride: _enum([
		"NO_CONSTRAINT",
		"us",
		"us_cr"
	])
}) });
const providerListSchema = object({
	defaultProviderId: string(),
	data: array(unknown()).catch([])
});
const openaiProviderId = object({ id: literal("openai") });
const openaiProvider = object({ settings: object({ type: literal("openai") }) });
const configResponseSchema = object({ config: object({
	model_provider: literal("openai").nullable(),
	chatgpt_base_url: string().nullish()
}) });
const initializeResultSchema = object({
	codexHome: string(),
	platformOs: unknown().optional()
});
const workspaceReadyNotification = object({ reason: literal("workspaceRoutingReady") });
const unsupportedRpcError = object({ code: literal(-32601) });
const requestIds = {
	initialize: 1,
	account: 2,
	provider: 3,
	config: 4,
	quota: 5,
	confirmAccount: 6,
	confirmConfig: 7
};
function accountStatus(snapshot, directory) {
	if (snapshot.account === null && snapshot.requiresOpenaiAuth) return { status: "signed-out" };
	if (snapshot.account === null || snapshot.account.type !== "chatgpt") return { status: "unavailable" };
	if (snapshot.userId === null) return { status: "signed-in-unverified" };
	return {
		status: "ready",
		directory,
		userId: snapshot.userId
	};
}
function chatgptOrigin(value) {
	if (!value.startsWith("https://") || /[\s\\]/u.test(value)) return null;
	try {
		const url = new URL(value);
		if (url.port || url.username || url.password || url.search || url.hash) return null;
		const host = url.hostname;
		return host === "chat.openai.com" || host === "chatgpt.com" || host.endsWith(".chatgpt.com") || host === "chatgpt-staging.com" || host.endsWith(".chatgpt-staging.com") ? url.origin : null;
	} catch {
		return null;
	}
}
function readWorkspace(value) {
	const parsed = workspaceResponseSchema.safeParse(value);
	if (!parsed.success) return null;
	const { chatgptAccountId, backendOrigin, accountRoutingOverride } = parsed.data.workspaceRouting;
	if (chatgptOrigin(backendOrigin) !== backendOrigin) return null;
	return {
		accountId: chatgptAccountId,
		origin: backendOrigin,
		override: accountRoutingOverride
	};
}
function matchesWorkspace(expected, actual) {
	return actual !== null && expected.accountId === actual.accountId && expected.origin === actual.origin && expected.override === actual.override;
}
function defaultProvider(value) {
	const providers = providerListSchema.safeParse(value);
	if (!providers.success) return "unavailable";
	if (providers.data.defaultProviderId !== "openai") return "custom";
	const entries = providers.data.data.filter((item) => openaiProviderId.safeParse(item).success);
	return entries.length === 1 && openaiProvider.safeParse(entries[0]).success ? "openai" : "unavailable";
}
function matchesConfigOrigin(value, workspace) {
	const parsed = configResponseSchema.safeParse(value);
	if (!parsed.success) return false;
	const { chatgpt_base_url: baseUrl } = parsed.data.config;
	if (baseUrl == null) return workspace.origin === defaultChatgptOrigin;
	return chatgptOrigin(baseUrl) === workspace.origin;
}
function request(id, method, params) {
	return JSON.stringify({
		id,
		method,
		params
	}) + "\n";
}
function readAccount(id) {
	return request(id, "account/read", { refreshToken: false });
}
function readConfig(id) {
	return request(id, "config/read", { includeLayers: false });
}
async function readCodexAccount(profile, signal, run, authorizeUsage) {
	const platformOs = U ? "windows" : B ? "macos" : t;
	const probe = {
		expectedId: requestIds.initialize,
		outcome: { status: "unavailable" }
	};
	let workspace = null;
	let usage = usageUnavailable;
	const result = await run({
		executable: profile.executable,
		args: [
			"app-server",
			"--listen",
			"stdio://"
		],
		profile: {
			variable: "CODEX_HOME",
			directory: profile.directory
		},
		signal,
		timeoutMs: authorizeUsage ? 10500 : 8e3,
		captureStdout: false,
		initialInput: request(requestIds.initialize, "initialize", {
			clientInfo: {
				name: "orca_warmup",
				title: "Warmup",
				version: "1.0.2"
			},
			capabilities: authorizeUsage ? { experimentalApi: true } : void 0
		}),
		exchange(line, send) {
			const { expectedId } = probe;
			const response = JSON.parse(line);
			const parsedResponse = objectSchema.safeParse(response);
			if (!parsedResponse.success) throw new Error("Invalid App Server message");
			const message = parsedResponse.data;
			if (Object.hasOwn(message, "method")) {
				if (authorizeUsage && expectedId !== requestIds.initialize && message.method === "account/updated" && !workspaceReadyNotification.safeParse(message.params).success) {
					probe.outcome = {
						status: "unavailable",
						usage: usageUnverified
					};
					return true;
				}
				return;
			}
			if (message.id !== expectedId) return;
			const payload = Object.hasOwn(message, "error") ? void 0 : message.result;
			const unsupported = unsupportedRpcError.safeParse(message.error).success;
			if (expectedId === requestIds.initialize) {
				const initialized = initializeResultSchema.safeParse(payload);
				if (!initialized.success) return true;
				if (initialized.data.platformOs !== platformOs || normalize(initialized.data.codexHome) !== profile.directory) {
					probe.outcome = { status: "profile-unavailable" };
					return true;
				}
				probe.expectedId = requestIds.account;
				send("{\"method\":\"initialized\"}\n" + readAccount(probe.expectedId));
				return;
			}
			if (expectedId === requestIds.account) {
				const account = accountSnapshotSchema.safeParse(payload);
				if (!account.success) return true;
				const outcome = accountStatus(account.data, profile.directory);
				probe.outcome = outcome;
				if (outcome.status !== "ready" || !authorizeUsage) return true;
				workspace = readWorkspace(payload);
				if (!workspace || authorizeUsage(outcome.directory, outcome.userId) !== true) {
					probe.outcome = {
						...outcome,
						usage: usageUnverified
					};
					return true;
				}
				probe.outcome = {
					...outcome,
					usage: usageUnavailable
				};
				probe.expectedId = requestIds.provider;
				send(request(probe.expectedId, "modelProvider/list", {}));
				return;
			}
			const { outcome } = probe;
			if (!workspace || outcome.status !== "ready") return true;
			if (expectedId === requestIds.provider) {
				const provider = defaultProvider(payload);
				if (provider !== "openai") {
					probe.outcome = {
						...outcome,
						usage: unsupported || provider === "custom" ? usageUnsupported : usageUnavailable
					};
					return true;
				}
				probe.expectedId = requestIds.config;
				send(readConfig(probe.expectedId));
				return;
			}
			if (expectedId === requestIds.config) {
				if (!matchesConfigOrigin(payload, workspace)) {
					probe.outcome = {
						...outcome,
						usage: usageUnverified
					};
					return true;
				}
				probe.expectedId = requestIds.quota;
				send(request(probe.expectedId, "account/rateLimits/read", { excludeResetCreditDetails: true }));
				return;
			}
			if (expectedId === requestIds.quota) {
				usage = unsupported ? usageUnsupported : readUsage(payload, workspace.accountId, Date.now());
				probe.expectedId = requestIds.confirmAccount;
				send(readAccount(probe.expectedId));
				return;
			}
			if (expectedId === requestIds.confirmConfig) {
				probe.outcome = {
					...outcome,
					usage: matchesConfigOrigin(payload, workspace) ? usage : usageUnverified
				};
				return true;
			}
			const account = accountSnapshotSchema.safeParse(payload);
			if (!account.success) {
				probe.outcome = {
					...outcome,
					usage: usageUnverified
				};
				return true;
			}
			const confirmed = accountStatus(account.data, profile.directory);
			if (confirmed.status !== "ready") probe.outcome = confirmed;
			else if (confirmed.userId !== outcome.userId) probe.outcome = { status: "signed-in-unverified" };
			else if (!matchesWorkspace(workspace, readWorkspace(payload))) probe.outcome = {
				...outcome,
				usage: usageUnverified
			};
			else if (usage.status === "unknown") probe.outcome = {
				...outcome,
				usage
			};
			else {
				probe.expectedId = requestIds.confirmConfig;
				send(readConfig(probe.expectedId));
				return;
			}
			return true;
		}
	});
	const { outcome, expectedId } = probe;
	if (signal.aborted) return {
		status: "canceled",
		reason: "canceled"
	};
	if (result.kind === "exited" && result.code === 0) return outcome;
	if (outcome.status === "ready" && expectedId >= requestIds.provider && (result.kind !== "failed" || result.reason !== "canceled")) return {
		...outcome,
		usage: usageUnavailable
	};
	if (result.kind === "failed") return processFailure(result);
	return { status: "unavailable" };
}
// src/providers/codex/provider.ts
const versionPattern = /^codex-cli (\d+)\.(\d+)\.(\d+)(\S*)$/;
const minimumVersion = [
	0,
	174,
	0
];
async function checkCodexReadiness(settings, signal, authorizeUsage) {
	if (signal.aborted) return {
		status: "canceled",
		reason: "canceled"
	};
	const localAppData = U ? process.env.LOCALAPPDATA : void 0;
	const resolution = await resolveProfile("codex", settings, { extraDirectories: localAppData ? [join(localAppData, "Programs", "OpenAI", "Codex", "bin")] : [] });
	if (resolution.kind !== "resolved") return { status: resolution.kind };
	return probeCodexProfile(resolution.profile, signal, runProcess, authorizeUsage);
}
async function probeCodexProfile(profile, signal, run = runProcess, authorizeUsage) {
	if (signal.aborted) return {
		status: "canceled",
		reason: "canceled"
	};
	const processProfile = {
		variable: "CODEX_HOME",
		directory: profile.directory
	};
	const version = await checkCliVersion(profile.executable, processProfile, signal, run, versionPattern, minimumVersion);
	if (version) return version;
	return readCodexAccount(profile, signal, run, authorizeUsage);
}
// src/worker.ts
var worker_exports = /* @__PURE__ */ __exportAll({
	deactivate: () => deactivate,
	default: () => activate
});
let shutdown;
async function activate(orca) {
	const { host, attach, readInterval, readEnabled, logPolling, logProviderSettings, resetStatusBar } = createOrcaReadinessHost(orca);
	const enabled = await readEnabled(AbortSignal.timeout(3e3)).catch(() => {
		logProviderSettings();
		return {
			codex: false,
			claude: false
		};
	});
	const profiles = defaultProfiles();
	const readiness = createReadiness(host, {
		codex: checkCodexReadiness,
		claude: checkClaudeReadiness
	}, profiles, enabled);
	const poller = createProviderPoller({
		readInterval,
		log: logPolling,
		check(signal) {
			return readiness.checkBoth(signal, "automatic");
		}
	});
	const detach = attach(readiness, () => poller.reload(), (signal) => canAccessClaude(profiles.claude, signal));
	shutdown = async () => {
		detach();
		await Promise.all([readiness.close(), poller.close()]);
		await resetStatusBar();
	};
}
async function deactivate() {
	await shutdown?.();
	shutdown = void 0;
}
export { deactivate as n, worker_exports as r, activate as t };

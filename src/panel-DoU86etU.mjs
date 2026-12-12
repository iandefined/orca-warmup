import { a as _enum, d as object, i as warmUpInterval, n as intervalSetting, p as string, s as boolean, t as warmUpIntervalSchema, u as number } from "./preferences-D90n_6IQ.mjs";
// src/types/agents-view.ts
const agentViewSchema = object({
	enabled: boolean(),
	visible: boolean(),
	label: string(),
	tone: _enum([
		"neutral",
		"success",
		"warning"
	]),
	fiveHour: number().nonnegative().nullable(),
	weekly: number().nonnegative().nullable()
});
const agentsViewSchema = object({
	codex: agentViewSchema,
	claude: agentViewSchema
});
const manualCheckSchema = object({ hasVisibleProvider: boolean() });
// src/ui/agents/panel.ts
function createCard(template, name, id) {
	const card = template.content.firstElementChild?.cloneNode(true);
	if (!(card instanceof HTMLElement)) throw new Error("Agent card template is missing");
	card.dataset.agent = id;
	element(card, "h2").textContent = name;
	element(card, "use").setAttribute("href", `#${id}`);
	const status = element(card, ".badge");
	const label = element(status, "span");
	const windows = [createWindow(element(card, ".five-hour")), createWindow(element(card, ".weekly"))];
	return {
		card,
		render(agent) {
			card.hidden = !agent.enabled || !agent.visible;
			if (card.hidden) return;
			status.dataset.tone = agent.tone;
			label.textContent = agent.label;
			windows[0](agent.fiveHour);
			windows[1](agent.weekly);
		}
	};
}
function element(root, selector) {
	const node = root.querySelector(selector);
	if (!node) throw new Error(`Warmup is missing ${selector}`);
	return node;
}
function createWindow(row) {
	const track = element(row, ".track");
	const value = element(row, ".value");
	const segments = Array.from({ length: 11 }, () => row.ownerDocument.createElement("span"));
	track.append(...segments);
	return (used) => {
		value.textContent = used === null ? "—" : `${Math.round(used)}%`;
		value.setAttribute("aria-label", used === null ? "Usage unavailable" : `${Math.round(used)} percent used`);
		const filled = used === null ? 0 : Math.round(used / 100 * segments.length);
		segments.forEach((segment, index) => segment.classList.toggle("filled", index < filled));
	};
}
function mountAgents(api, document) {
	const template = element(document, "#agent-card");
	const list = element(document, ".providers");
	const codex = createCard(template, "Codex", "codex");
	const claude = createCard(template, "Claude Code", "claude");
	list.append(codex.card, claude.card);
	const error = element(document, "#message");
	const loadError = element(document, "#load-error");
	const check = element(document, "#check");
	const checkStatus = element(document, "#check-status");
	const settings = element(document, "#settings");
	const interval = element(settings, "#interval");
	interval.min = String(warmUpInterval.minimum);
	interval.max = String(warmUpInterval.maximum);
	const save = element(settings, "button[type=\"submit\"]");
	const toggle = element(document, "#settings-toggle");
	const claudeUnavailable = element(settings, "#claude-unavailable");
	const switches = {
		codex: element(settings, "#codex-enabled"),
		claude: element(settings, "#claude-enabled")
	};
	let view;
	let claudeAccessible;
	let claudeProbe;
	let checking = false;
	const writing = /* @__PURE__ */ new Set();
	function showError(message) {
		error.textContent = message;
		error.hidden = message.length === 0;
	}
	function updateCheckButton() {
		check.disabled = checking || writing.size > 0 || !(view?.codex.enabled || view?.claude.enabled);
	}
	function syncSwitches() {
		claudeUnavailable.hidden = claudeAccessible !== false;
		for (const provider of ["codex", "claude"]) {
			if (writing.has(provider)) continue;
			const available = provider === "codex" || claudeAccessible === true;
			switches[provider].checked = available && (view?.[provider].enabled ?? false);
			switches[provider].disabled = !view || !available;
		}
	}
	function render(next) {
		view = next;
		loadError.hidden = true;
		codex.render(next.codex);
		claude.render(next.claude);
		if (next.codex.visible || next.claude.visible) checkStatus.hidden = true;
		syncSwitches();
		updateCheckButton();
	}
	function renderIncoming(payload) {
		const next = agentsViewSchema.safeParse(payload);
		if (!next.success) {
			loadError.hidden = false;
			return false;
		}
		render(next.data);
		return true;
	}
	async function refreshClaudeAccess() {
		claudeProbe?.abort();
		claudeProbe = new AbortController();
		const { signal } = claudeProbe;
		claudeAccessible = void 0;
		syncSwitches();
		const accessible = await api.plugin.request("warmup.claudeAccess", void 0, { signal }).catch(() => false);
		if (!signal.aborted) {
			claudeAccessible = accessible;
			syncSwitches();
		}
	}
	for (const provider of ["codex", "claude"]) {
		const input = switches[provider];
		input.addEventListener("change", async () => {
			writing.add(provider);
			input.disabled = true;
			updateCheckButton();
			showError("");
			try {
				await api.plugin.request("warmup.setProvider", {
					provider,
					enabled: input.checked
				});
			} catch {
				input.checked = view?.[provider].enabled ?? false;
				showError("Could not save the provider setting.");
			} finally {
				writing.delete(provider);
				syncSwitches();
				updateCheckButton();
			}
		});
	}
	let receivedUpdate = false;
	api.plugin.on("warmup.agentsChanged", (view) => {
		receivedUpdate = renderIncoming(view) || receivedUpdate;
	});
	api.plugin.request("warmup.agents").then((view) => {
		if (!receivedUpdate) renderIncoming(view);
	}, () => {
		if (!receivedUpdate) loadError.hidden = false;
	});
	check.addEventListener("click", async () => {
		checking = true;
		checkStatus.hidden = true;
		updateCheckButton();
		showError("");
		try {
			const result = manualCheckSchema.parse(await api.plugin.request("warmup.check"));
			checkStatus.hidden = result.hasVisibleProvider || view?.codex.visible === true || view?.claude.visible === true;
		} catch {
			showError("Could not check provider readiness.");
		} finally {
			checking = false;
			updateCheckButton();
		}
	});
	function displaySettings(open) {
		settings.hidden = !open;
		toggle.setAttribute("aria-expanded", String(open));
	}
	toggle.addEventListener("click", async () => {
		const open = settings.hidden !== false;
		displaySettings(open);
		if (!open) return;
		showError("");
		refreshClaudeAccess();
		interval.disabled = true;
		save.disabled = true;
		try {
			const value = await api.settings.get(intervalSetting);
			const minutes = warmUpIntervalSchema.safeParse(value ?? warmUpInterval.default);
			interval.value = minutes.success ? String(minutes.data) : "";
			save.disabled = false;
		} catch {
			showError("Could not load the warm up interval.");
		} finally {
			interval.disabled = false;
		}
	});
	settings.addEventListener("submit", async (event) => {
		event.preventDefault();
		if (save.disabled || !settings.reportValidity()) return;
		const minutes = warmUpIntervalSchema.safeParse(interval.valueAsNumber);
		if (!minutes.success) return;
		save.disabled = true;
		showError("");
		try {
			await api.settings.set(intervalSetting, minutes.data);
			displaySettings(false);
			toggle.focus();
		} catch {
			showError("Could not save the warm up interval.");
		} finally {
			save.disabled = false;
		}
	});
}
export { mountAgents };

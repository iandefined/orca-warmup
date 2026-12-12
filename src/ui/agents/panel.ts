import type { OrcaFrameApi } from "orca/frame";

import { intervalSetting, warmUpInterval } from "@/constants/preferences";
import { type AgentView, type AgentsView, agentsViewSchema, manualCheckSchema } from "@/types/agents-view";
import { warmUpIntervalSchema } from "@/types/preferences";

function createCard(template: HTMLTemplateElement, name: string, id: "codex" | "claude") {
  const card = template.content.firstElementChild?.cloneNode(true);
  if (!(card instanceof HTMLElement)) throw new Error("Agent card template is missing");
  card.dataset.agent = id;
  element(card, "h2").textContent = name;
  element(card, "use").setAttribute("href", `#${id}`);
  const status = element<HTMLElement>(card, ".badge");
  const label = element(status, "span");
  const windows = [createWindow(element(card, ".five-hour")), createWindow(element(card, ".weekly"))];

  return {
    card,
    render(agent: AgentView) {
      card.hidden = !agent.enabled || !agent.visible;
      if (card.hidden) return;
      status.dataset.tone = agent.tone;
      label.textContent = agent.label;
      windows[0](agent.fiveHour);
      windows[1](agent.weekly);
    }
  };
}

function element<T extends Element = Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Warmup is missing ${selector}`);
  return node;
}

function createWindow(row: Element): (used: number | null) => void {
  const track = element(row, ".track");
  const value = element(row, ".value");
  const segments = Array.from({ length: 11 }, () => row.ownerDocument.createElement("span"));
  track.append(...segments);
  return (used) => {
    value.textContent = used === null ? "—" : `${Math.round(used)}%`;
    value.setAttribute("aria-label", used === null ? "Usage unavailable" : `${Math.round(used)} percent used`);
    const filled = used === null ? 0 : Math.round((used / 100) * segments.length);
    segments.forEach((segment, index) => segment.classList.toggle("filled", index < filled));
  };
}

export function mountAgents(api: OrcaFrameApi, document: Document): void {
  const template = element<HTMLTemplateElement>(document, "#agent-card");
  const list = element(document, ".providers");
  const codex = createCard(template, "Codex", "codex");
  const claude = createCard(template, "Claude Code", "claude");
  list.append(codex.card, claude.card);

  const error = element<HTMLElement>(document, "#message");
  const loadError = element<HTMLElement>(document, "#load-error");
  const check = element<HTMLButtonElement>(document, "#check");
  const checkStatus = element<HTMLElement>(document, "#check-status");
  const settings = element<HTMLFormElement>(document, "#settings");
  const interval = element<HTMLInputElement>(settings, "#interval");
  interval.min = String(warmUpInterval.minimum);
  interval.max = String(warmUpInterval.maximum);
  const save = element<HTMLButtonElement>(settings, 'button[type="submit"]');
  const toggle = element<HTMLButtonElement>(document, "#settings-toggle");
  const claudeUnavailable = element<HTMLElement>(settings, "#claude-unavailable");
  const switches = {
    codex: element<HTMLInputElement>(settings, "#codex-enabled"),
    claude: element<HTMLInputElement>(settings, "#claude-enabled")
  };
  let view: AgentsView | undefined;
  let claudeAccessible: boolean | undefined;
  let claudeProbe: AbortController | undefined;
  let checking = false;
  const writing = new Set<keyof AgentsView>();

  function showError(message: string): void {
    error.textContent = message;
    error.hidden = message.length === 0;
  }

  function updateCheckButton(): void {
    check.disabled = checking || writing.size > 0 || !(view?.codex.enabled || view?.claude.enabled);
  }

  function syncSwitches(): void {
    claudeUnavailable.hidden = claudeAccessible !== false;
    for (const provider of ["codex", "claude"] as const) {
      if (writing.has(provider)) continue;
      const available = provider === "codex" || claudeAccessible === true;
      switches[provider].checked = available && (view?.[provider].enabled ?? false);
      switches[provider].disabled = !view || !available;
    }
  }

  function render(next: AgentsView): void {
    view = next;
    loadError.hidden = true;
    codex.render(next.codex);
    claude.render(next.claude);
    if (next.codex.visible || next.claude.visible) checkStatus.hidden = true;
    syncSwitches();
    updateCheckButton();
  }

  function renderIncoming(payload: unknown): boolean {
    const next = agentsViewSchema.safeParse(payload);
    if (!next.success) {
      loadError.hidden = false;
      return false;
    }
    render(next.data);
    return true;
  }

  async function refreshClaudeAccess(): Promise<void> {
    claudeProbe?.abort();
    claudeProbe = new AbortController();
    const { signal } = claudeProbe;
    claudeAccessible = undefined;
    syncSwitches();
    const accessible = await api.plugin.request("warmup.claudeAccess", undefined, { signal }).catch(() => false);
    if (!signal.aborted) {
      claudeAccessible = accessible;
      syncSwitches();
    }
  }

  for (const provider of ["codex", "claude"] as const) {
    const input = switches[provider];
    input.addEventListener("change", async () => {
      writing.add(provider);
      input.disabled = true;
      updateCheckButton();
      showError("");
      try {
        await api.plugin.request("warmup.setProvider", { provider, enabled: input.checked });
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
  void api.plugin.request("warmup.agents").then(
    (view) => {
      if (!receivedUpdate) renderIncoming(view);
    },
    () => {
      if (!receivedUpdate) loadError.hidden = false;
    }
  );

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

  function displaySettings(open: boolean): void {
    settings.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  }

  toggle.addEventListener("click", async () => {
    const open = settings.hidden !== false;
    displaySettings(open);
    if (!open) return;
    showError("");
    void refreshClaudeAccess();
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

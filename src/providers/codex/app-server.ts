import { normalize } from "node:path";

import { isMacOS, isWindows, platform } from "std-env";
import { z } from "zod";

import type { LocalProfile, runProcess } from "@/platform/process";
import { processFailure } from "@/providers/cli";
import type { AuthorizeUsage, ProbeResult } from "@/providers/types";
import type { UsageReading } from "@/types/usage";

import { readUsage } from "./usage";

const defaultChatgptOrigin = "https://chatgpt.com";
const usageUnavailable = { status: "unknown", reason: "unavailable" } as const;
const usageUnverified = { status: "unknown", reason: "identity-unverified" } as const;
const usageUnsupported = { status: "unknown", reason: "unsupported" } as const;

const objectSchema = z.record(z.string(), z.unknown());
const accountIdentifier = z.string().refine((id) => id.trim().length > 0);
const accountSnapshotSchema = z.object({
  requiresOpenaiAuth: z.boolean(),
  account: z.object({ type: z.string() }).nullable(),
  userId: accountIdentifier.nullable().catch(null)
});
const workspaceResponseSchema = z.object({
  workspaceRouting: z.object({
    chatgptAccountId: accountIdentifier,
    backendOrigin: z.string(),
    accountRoutingOverride: z.enum(["NO_CONSTRAINT", "us", "us_cr"])
  })
});
const providerListSchema = z.object({ defaultProviderId: z.string(), data: z.array(z.unknown()).catch([]) });
const openaiProviderId = z.object({ id: z.literal("openai") });
const openaiProvider = z.object({ settings: z.object({ type: z.literal("openai") }) });
const configResponseSchema = z.object({
  config: z.object({
    model_provider: z.literal("openai").nullable(),
    chatgpt_base_url: z.string().nullish()
  })
});
const initializeResultSchema = z.object({ codexHome: z.string(), platformOs: z.unknown().optional() });
const workspaceReadyNotification = z.object({ reason: z.literal("workspaceRoutingReady") });
const unsupportedRpcError = z.object({ code: z.literal(-32601) });

type WorkspaceRouting = {
  accountId: string;
  origin: string;
  override: string;
};

const requestIds = {
  initialize: 1,
  account: 2,
  provider: 3,
  config: 4,
  quota: 5,
  confirmAccount: 6,
  confirmConfig: 7
} as const;

function accountStatus(snapshot: z.infer<typeof accountSnapshotSchema>, directory: string): ProbeResult {
  if (snapshot.account === null && snapshot.requiresOpenaiAuth) {
    return { status: "signed-out" };
  }
  if (snapshot.account === null || snapshot.account.type !== "chatgpt") {
    return { status: "unavailable" };
  }
  if (snapshot.userId === null) {
    return { status: "signed-in-unverified" };
  }
  return { status: "ready", directory, userId: snapshot.userId };
}

function chatgptOrigin(value: string): string | null {
  if (!value.startsWith("https://") || /[\s\\]/u.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.port || url.username || url.password || url.search || url.hash) return null;
    const host = url.hostname;
    const firstParty =
      host === "chat.openai.com" ||
      host === "chatgpt.com" ||
      host.endsWith(".chatgpt.com") ||
      host === "chatgpt-staging.com" ||
      host.endsWith(".chatgpt-staging.com");
    return firstParty ? url.origin : null;
  } catch {
    return null;
  }
}

function readWorkspace(value: unknown): WorkspaceRouting | null {
  const parsed = workspaceResponseSchema.safeParse(value);
  if (!parsed.success) return null;
  const { chatgptAccountId, backendOrigin, accountRoutingOverride } = parsed.data.workspaceRouting;
  if (chatgptOrigin(backendOrigin) !== backendOrigin) return null;
  return { accountId: chatgptAccountId, origin: backendOrigin, override: accountRoutingOverride };
}

function matchesWorkspace(expected: WorkspaceRouting, actual: WorkspaceRouting | null): boolean {
  return (
    actual !== null &&
    expected.accountId === actual.accountId &&
    expected.origin === actual.origin &&
    expected.override === actual.override
  );
}

function defaultProvider(value: unknown): "openai" | "custom" | "unavailable" {
  const providers = providerListSchema.safeParse(value);
  if (!providers.success) return "unavailable";
  if (providers.data.defaultProviderId !== "openai") return "custom";
  const entries = providers.data.data.filter((item) => openaiProviderId.safeParse(item).success);
  return entries.length === 1 && openaiProvider.safeParse(entries[0]).success ? "openai" : "unavailable";
}

function matchesConfigOrigin(value: unknown, workspace: WorkspaceRouting): boolean {
  const parsed = configResponseSchema.safeParse(value);
  if (!parsed.success) return false;
  // Only the routing fields are needed from the effective configuration response.
  const { chatgpt_base_url: baseUrl } = parsed.data.config;
  if (baseUrl == null) return workspace.origin === defaultChatgptOrigin;
  return chatgptOrigin(baseUrl) === workspace.origin;
}

function request(id: number, method: string, params: Record<string, unknown>): string {
  return JSON.stringify({ id, method, params }) + "\n";
}

function readAccount(id: number): string {
  return request(id, "account/read", { refreshToken: false });
}

function readConfig(id: number): string {
  return request(id, "config/read", { includeLayers: false });
}

export async function readCodexAccount(
  profile: LocalProfile,
  signal: AbortSignal,
  run: typeof runProcess,
  authorizeUsage?: AuthorizeUsage
): Promise<ProbeResult> {
  const platformOs = isWindows ? "windows" : isMacOS ? "macos" : platform;
  const probe: { expectedId: number; outcome: ProbeResult } = {
    expectedId: requestIds.initialize,
    outcome: { status: "unavailable" }
  };
  let workspace: WorkspaceRouting | null = null;
  let usage: UsageReading = usageUnavailable;
  const result = await run({
    executable: profile.executable,
    args: ["app-server", "--listen", "stdio://"],
    profile: { variable: "CODEX_HOME", directory: profile.directory },
    signal,
    timeoutMs: authorizeUsage ? 10_500 : 8000,
    captureStdout: false,
    initialInput: request(requestIds.initialize, "initialize", {
      clientInfo: { name: "orca_warmup", title: "Warmup", version: "1.0.2" },
      capabilities: authorizeUsage ? { experimentalApi: true } : undefined
    }),
    exchange(line, send) {
      const { expectedId } = probe;
      const response: unknown = JSON.parse(line);
      const parsedResponse = objectSchema.safeParse(response);
      if (!parsedResponse.success) {
        throw new Error("Invalid App Server message");
      }
      const message = parsedResponse.data;

      if (Object.hasOwn(message, "method")) {
        if (
          authorizeUsage &&
          expectedId !== requestIds.initialize &&
          message.method === "account/updated" &&
          !workspaceReadyNotification.safeParse(message.params).success
        ) {
          probe.outcome = { status: "unavailable", usage: usageUnverified };
          return true;
        }
        return;
      }
      if (message.id !== expectedId) return;
      const payload = Object.hasOwn(message, "error") ? undefined : message.result;
      const unsupported = unsupportedRpcError.safeParse(message.error).success;

      if (expectedId === requestIds.initialize) {
        const initialized = initializeResultSchema.safeParse(payload);
        if (!initialized.success) return true;
        if (initialized.data.platformOs !== platformOs || normalize(initialized.data.codexHome) !== profile.directory) {
          probe.outcome = { status: "profile-unavailable" };
          return true;
        }
        probe.expectedId = requestIds.account;
        send('{"method":"initialized"}\n' + readAccount(probe.expectedId));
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
          probe.outcome = { ...outcome, usage: usageUnverified };
          return true;
        }
        probe.outcome = { ...outcome, usage: usageUnavailable };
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
          probe.outcome = { ...outcome, usage: usageUnverified };
          return true;
        }
        // Each RPC reloads configuration. The server offers no atomic routing assertion for a quota read.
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
        probe.outcome = { ...outcome, usage: matchesConfigOrigin(payload, workspace) ? usage : usageUnverified };
        return true;
      }

      const account = accountSnapshotSchema.safeParse(payload);
      if (!account.success) {
        probe.outcome = { ...outcome, usage: usageUnverified };
        return true;
      }

      const confirmed = accountStatus(account.data, profile.directory);
      if (confirmed.status !== "ready") {
        probe.outcome = confirmed;
      } else if (confirmed.userId !== outcome.userId) {
        probe.outcome = { status: "signed-in-unverified" };
      } else if (!matchesWorkspace(workspace, readWorkspace(payload))) {
        probe.outcome = { ...outcome, usage: usageUnverified };
      } else if (usage.status === "unknown") {
        probe.outcome = { ...outcome, usage };
      } else {
        probe.expectedId = requestIds.confirmConfig;
        send(readConfig(probe.expectedId));
        return;
      }
      return true;
    }
  });

  const { outcome, expectedId } = probe;
  if (signal.aborted) return { status: "canceled", reason: "canceled" };
  if (result.kind === "exited" && result.code === 0) return outcome;
  if (
    outcome.status === "ready" &&
    expectedId >= requestIds.provider &&
    (result.kind !== "failed" || result.reason !== "canceled")
  ) {
    return { ...outcome, usage: usageUnavailable };
  }
  if (result.kind === "failed") {
    return processFailure(result);
  }
  return { status: "unavailable" };
}

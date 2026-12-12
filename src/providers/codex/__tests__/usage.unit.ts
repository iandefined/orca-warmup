import { tmpdir } from "node:os";
import { join } from "node:path";

import { isMacOS, isWindows, platform } from "std-env";
import { expect, test, vi } from "vite-plus/test";

import type { ProcessResult, runProcess } from "@/platform/process";
import { probeCodexProfile } from "@/providers/codex/provider";
import type { AuthorizeUsage } from "@/providers/types";

const profile = { executable: join(tmpdir(), "codex-fixture"), directory: join(tmpdir(), "selected") };
const platformOs = isWindows ? "windows" : isMacOS ? "macos" : platform;
const workspace = {
  chatgptAccountId: "fixture-workspace",
  backendOrigin: "https://chatgpt.com",
  accountRoutingOverride: "NO_CONSTRAINT"
};
const account = {
  account: { type: "chatgpt" },
  requiresOpenaiAuth: true,
  userId: "fixture-user",
  workspaceRouting: workspace
};
const openai = { defaultProviderId: "openai", data: [{ id: "openai", settings: { type: "openai" } }] };
const config = { config: { model_provider: "openai", chatgpt_base_url: "https://chatgpt.com/backend-api/" } };
const quota = {
  accountId: workspace.chatgptAccountId,
  ordinaryUsageAllowed: true,
  rateLimits: { limitId: null, primary: { usedPercent: 0, windowDurationMins: 300 }, secondary: null }
};
const ready = { status: "ready", directory: profile.directory, userId: account.userId };
const unavailable = { status: "unknown", reason: "unavailable" };
const unverified = { status: "unknown", reason: "identity-unverified" };
const unsupported = { status: "unknown", reason: "unsupported" };

type Fixture = {
  deliver: (message: unknown) => boolean | void;
  sent: unknown[];
  controller: AbortController;
};

function acceptDefaultProvider(deliver: Fixture["deliver"]): void {
  deliver({ id: 3, result: openai });
  deliver({ id: 4, result: { config: { model_provider: null } } });
}

function confirmAccount(deliver: Fixture["deliver"]): void {
  if (deliver({ id: 6, result: account }) !== true) deliver({ id: 7, result: config });
}

function check(
  script: (fixture: Fixture) => ProcessResult | void,
  authorize: AuthorizeUsage = () => true,
  accountRead: unknown = account
) {
  const controller = new AbortController();
  const run: typeof runProcess = async ({ args, exchange, initialInput, captureStdout }) => {
    if (args[0] === "--version") return { kind: "exited", code: 0, stdout: "codex-cli 0.174.0" };
    expect(initialInput).toContain('"capabilities":{"experimentalApi":true}');
    expect(captureStdout).toBe(false);
    const sent: unknown[] = [];
    const send = (data: string) => {
      for (const line of data.trim().split("\n")) sent.push(JSON.parse(line) as unknown);
    };
    const deliver = (message: unknown) => exchange?.(JSON.stringify(message), send);
    deliver({ id: 1, result: { platformOs, codexHome: profile.directory } });
    expect(sent.splice(0)).toEqual([
      { method: "initialized" },
      { id: 2, method: "account/read", params: { refreshToken: false } }
    ]);
    deliver({ id: 2, result: accountRead });
    return script({ deliver, sent, controller }) ?? { kind: "exited", code: 0, stdout: "" };
  };
  return probeCodexProfile(profile, controller.signal, run, authorize);
}

test("Codex reads one account-bound quota sample and captures when it arrived", async () => {
  const authorize = vi.fn(() => true);
  const observedAt = 1_800_000_000_000;
  const result = await check(({ deliver, sent }) => {
    expect(authorize).toHaveBeenCalledExactlyOnceWith(profile.directory, account.userId);
    expect(sent.splice(0)).toEqual([{ id: 3, method: "modelProvider/list", params: {} }]);
    deliver({ method: "account/updated", params: { reason: "workspaceRoutingReady" } });
    deliver({ id: 3, result: openai });
    expect(sent.splice(0)).toEqual([{ id: 4, method: "config/read", params: { includeLayers: false } }]);
    deliver({ id: 4, result: config });
    expect(sent.splice(0)).toEqual([
      { id: 5, method: "account/rateLimits/read", params: { excludeResetCreditDetails: true } }
    ]);
    const now = vi.spyOn(Date, "now").mockReturnValue(observedAt);
    try {
      deliver({
        id: 5,
        result: {
          ...quota,
          ordinaryUsageAllowed: false,
          rateLimitsByLimitId: {
            codex: {
              limitId: "codex",
              limitName: " Codex ",
              primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1_800_000_123 },
              secondary: { usedPercent: null, windowDurationMins: 10_080, resetsAt: -1 },
              rateLimitReachedType: "workspace_member_usage_limit_reached"
            },
            "codex-other": {
              limitName: "Hidden\u202elabel",
              secondary: { usedPercent: 0, windowDurationMins: 0, resetsAt: null },
              rateLimitReachedType: "new_unknown_type"
            },
            "wrong-id": { limitId: "other", primary: null },
            ["x".repeat(81)]: { primary: null }
          }
        }
      });
      now.mockReturnValue(observedAt + 1000);
      expect(sent.splice(0)).toEqual([{ id: 6, method: "account/read", params: { refreshToken: false } }]);
      deliver({ id: 6, result: account });
      expect(sent.splice(0)).toEqual([{ id: 7, method: "config/read", params: { includeLayers: false } }]);
      expect(deliver({ id: 7, result: config })).toBe(true);
      expect(sent).toEqual([]);
    } finally {
      now.mockRestore();
    }
  }, authorize);

  expect(result).toEqual({
    ...ready,
    usage: {
      status: "fresh",
      source: "app-server",
      observedAt,
      ordinaryUsageAllowed: false,
      buckets: [
        {
          id: "codex",
          name: "Codex",
          primary: { usedPercent: 12, durationMinutes: 300, resetsAt: 1_800_000_123_000 },
          secondary: { usedPercent: null, durationMinutes: 10_080, resetsAt: null },
          restricted: true
        },
        {
          id: "codex-other",
          name: null,
          primary: null,
          secondary: { usedPercent: 0, durationMinutes: null, resetsAt: null },
          restricted: null
        }
      ]
    }
  });
});

test("Codex preserves the legacy bucket and unknown ordinary usage when modern data is absent", async () => {
  const result = await check(({ deliver }) => {
    acceptDefaultProvider(deliver);
    deliver({
      id: 5,
      result: {
        ...quota,
        ordinaryUsageAllowed: undefined,
        rateLimits: { ...quota.rateLimits, spendControlReached: true },
        rateLimitsByLimitId: null
      }
    });
    confirmAccount(deliver);
  });
  expect(result).toEqual({
    ...ready,
    usage: {
      status: "fresh",
      source: "app-server",
      observedAt: expect.any(Number),
      ordinaryUsageAllowed: null,
      buckets: [
        {
          id: "codex",
          name: null,
          primary: { usedPercent: 0, durationMinutes: 300, resetsAt: null },
          secondary: null,
          restricted: true
        }
      ]
    }
  });
});

test("Codex retains explicit eligibility even when quota windows are unavailable", async () => {
  const result = await check(({ deliver }) => {
    acceptDefaultProvider(deliver);
    deliver({ id: 5, result: { ...quota, rateLimits: null } });
    confirmAccount(deliver);
  });
  expect(result).toEqual({
    ...ready,
    usage: {
      status: "fresh",
      source: "app-server",
      observedAt: expect.any(Number),
      ordinaryUsageAllowed: true,
      buckets: []
    }
  });
});

test("Codex caps bucket output and keeps the default bucket first", async () => {
  const result = await check(({ deliver }) => {
    const limits = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`model-${index}`, quota.rateLimits]));
    acceptDefaultProvider(deliver);
    deliver({
      id: 5,
      result: { ...quota, rateLimits: null, rateLimitsByLimitId: { ...limits, codex: quota.rateLimits } }
    });
    confirmAccount(deliver);
  });
  expect(result.usage?.status).toBe("fresh");
  if (result.usage?.status !== "fresh") return;
  expect(result.usage.buckets).toHaveLength(32);
  expect(result.usage.buckets[0]?.id).toBe("codex");
});

test.each([
  { name: "denied authorization", workspaceRouting: workspace, authorize: false },
  { name: "missing routing", workspaceRouting: null, authorize: true },
  { name: "missing workspace ID", workspaceRouting: { ...workspace, chatgptAccountId: " " }, authorize: true },
  {
    name: "non-Codex backend",
    workspaceRouting: { ...workspace, backendOrigin: "https://chatgpt.com.example" },
    authorize: true
  }
])("Codex skips quota for $name", async ({ workspaceRouting, authorize }) => {
  const result = await check(
    ({ sent }) => {
      expect(sent).toEqual([]);
    },
    () => authorize,
    {
      ...account,
      workspaceRouting
    }
  );
  expect(result).toEqual({ ...ready, usage: unverified });
});

test.each([
  { message: { result: { ...openai, defaultProviderId: "custom" } }, usage: unsupported },
  { message: { result: { defaultProviderId: "custom" } }, usage: unsupported },
  { message: { error: { code: -32601 } }, usage: unsupported },
  { message: { result: { ...openai, data: [...openai.data, ...openai.data] } }, usage: unavailable },
  {
    message: { result: { ...openai, data: [{ id: "openai", settings: { type: "customGateway" } }] } },
    usage: unavailable
  }
])("Codex skips quota without an unambiguous built-in default provider", async ({ message, usage }) => {
  const result = await check(({ deliver, sent }) => {
    expect(sent.splice(0)).toEqual([{ id: 3, method: "modelProvider/list", params: {} }]);
    expect(deliver({ id: 3, ...message })).toBe(true);
    expect(sent).toEqual([]);
  });
  expect(result).toEqual({ ...ready, usage });
});

test("Codex preserves App Server method and error property presence semantics", async () => {
  const result = await check(({ deliver, sent }) => {
    expect(sent.splice(0)).toEqual([{ id: 3, method: "modelProvider/list", params: {} }]);
    deliver({ id: 3, method: null, result: openai });
    expect(sent).toEqual([]);
    expect(deliver({ id: 3, error: null, result: openai })).toBe(true);
    expect(sent).toEqual([]);
  });

  expect(result).toEqual({ ...ready, usage: unavailable });
});

test.each([
  { name: "custom origin", model_provider: "openai", chatgpt_base_url: "https://gateway.example/backend-api/" },
  {
    name: "different ChatGPT origin",
    model_provider: "openai",
    chatgpt_base_url: "https://gov.chatgpt.com/backend-api/"
  },
  { name: "nonstandard port", model_provider: "openai", chatgpt_base_url: "https://chatgpt.com:8443/backend-api/" },
  { name: "userinfo", model_provider: "openai", chatgpt_base_url: "https://fixture-user@chatgpt.com/backend-api/" },
  { name: "custom provider", ...config.config, model_provider: "custom" },
  { name: "missing provider", ...config.config, model_provider: undefined }
])(
  "Codex skips quota when effective configuration is unverified ($name)",
  async ({ model_provider, chatgpt_base_url }) => {
    const result = await check(({ deliver, sent }) => {
      deliver({ id: 3, result: openai });
      expect(sent.at(-1)).toEqual({ id: 4, method: "config/read", params: { includeLayers: false } });
      expect(deliver({ id: 4, result: { config: { model_provider, chatgpt_base_url } } })).toBe(true);
      expect(sent).toHaveLength(2);
    });
    expect(result).toEqual({ ...ready, usage: unverified });
  }
);

test.each([
  { message: { result: { ...quota, accountId: null } }, usage: unverified },
  { message: { result: { ...quota, accountId: account.userId } }, usage: unverified },
  { message: { result: { ...quota, ordinaryUsageAllowed: null, rateLimits: {} } }, usage: unavailable },
  { message: { result: "malformed" }, usage: unavailable },
  { message: { error: { code: -32603 } }, usage: unavailable }
])("Codex keeps verified readiness when quota is unavailable or unbound", async ({ message, usage }) => {
  const result = await check(({ deliver, sent }) => {
    acceptDefaultProvider(deliver);
    deliver({ id: 5, ...message });
    expect(sent.at(-1)).toEqual({ id: 6, method: "account/read", params: { refreshToken: false } });
    expect(deliver({ id: 6, result: account })).toBe(true);
  });
  expect(result).toEqual({ ...ready, usage });
});

test.each([
  { result: { ...account, account: null }, expected: { status: "signed-out" } },
  { result: { ...account, userId: "different-user" }, expected: { status: "signed-in-unverified" } },
  { result: { ...account, workspaceRouting: null }, expected: { ...ready, usage: unverified } },
  {
    result: { ...account, workspaceRouting: { ...workspace, chatgptAccountId: "different-workspace" } },
    expected: { ...ready, usage: unverified }
  },
  {
    result: { ...account, workspaceRouting: { ...workspace, accountRoutingOverride: "us" } },
    expected: { ...ready, usage: unverified }
  }
])("Codex discards quota when the account re-read cannot confirm its scope", async ({ result, expected }) => {
  await expect(
    check(({ deliver }) => {
      acceptDefaultProvider(deliver);
      deliver({ id: 5, result: quota });
      expect(deliver({ id: 6, result })).toBe(true);
    })
  ).resolves.toEqual(expected);
});

test("Codex discards quota when the effective backend changes despite matching workspace routing", async () => {
  const result = await check(({ deliver }) => {
    acceptDefaultProvider(deliver);
    deliver({ id: 5, result: quota });
    deliver({ id: 6, result: account });
    deliver({
      id: 7,
      result: { config: { ...config.config, chatgpt_base_url: "https://gateway.example/backend-api/" } }
    });
  });
  expect(result).toEqual({ ...ready, usage: unverified });
});

test("Codex invalidates an in-flight sample on an account change notification", async () => {
  const result = await check(({ deliver, sent }) => {
    acceptDefaultProvider(deliver);
    deliver({ id: 5, result: quota });
    expect(deliver({ method: "account/updated", params: { authMode: "chatgpt", reason: null } })).toBe(true);
    expect(sent.at(-1)).toEqual({ id: 6, method: "account/read", params: { refreshToken: false } });
  });
  expect(result).toEqual({ status: "unavailable", usage: unverified });
});

test("Codex keeps readiness on quota timeout and discards everything on cancellation", async () => {
  const result = await check(({ deliver }) => {
    acceptDefaultProvider(deliver);
    return { kind: "failed", reason: "timeout" };
  });
  expect(result).toEqual({ ...ready, usage: unavailable });

  const canceled = await check(({ deliver, controller }) => {
    acceptDefaultProvider(deliver);
    deliver({ id: 5, result: quota });
    controller.abort();
    return { kind: "failed", reason: "canceled" };
  });
  expect(canceled).toEqual({ status: "canceled", reason: "canceled" });
});

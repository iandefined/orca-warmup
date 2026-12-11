import { Badge, Box, Button, Callout, Heading, Row, Stack, Text, env, read } from "orca";

import type { ProviderId, ProviderState } from "@/contracts/readiness";

import { checkProvider, readiness } from "./model";

type StatusPresentation = {
  label: string;
  detail: string;
  tone: "neutral" | "accent" | "success" | "warning" | "danger";
};

const providerName: Record<ProviderId, string> = {
  codex: "Codex",
  claude: "Claude Code"
};

function showStatus(provider: ProviderId, state: ProviderState | undefined): StatusPresentation {
  if (!state) {
    return {
      label: "Status loading",
      detail: "Loading the configured profile status.",
      tone: "neutral"
    };
  }

  const settingsPath = "Settings > Plugins > Warmup";

  switch (state.status) {
    case "not-configured":
      return {
        label: "Profile not set",
        detail: `No profile is configured. Set the ${providerName[provider]} profile in ${settingsPath}.`,
        tone: "neutral"
      };
    case "not-checked":
      return {
        label: "Not checked",
        detail: "A profile is set, but readiness has not been checked yet.",
        tone: "neutral"
      };
    case "checking":
      return {
        label: "Checking",
        detail: `Checking the configured ${providerName[provider]} profile.`,
        tone: "accent"
      };
    case "cli-missing":
      return {
        label: "CLI not found",
        detail: `Set the ${providerName[provider]} executable or install it, then review ${settingsPath}.`,
        tone: "danger"
      };
    case "cli-unsupported":
      return {
        label: "Unsupported CLI",
        detail: `Select a supported native ${providerName[provider]} executable in ${settingsPath}.`,
        tone: "warning"
      };
    case "profile-unavailable":
      return {
        label: "Profile unavailable",
        detail: `Review the configured ${providerName[provider]} profile path in ${settingsPath}.`,
        tone: "danger"
      };
    case "signed-out":
      return {
        label: "Signed out",
        detail: `Sign in to ${providerName[provider]} using the configured profile, then check again.`,
        tone: "warning"
      };
    case "signed-in-unverified":
      return {
        label: "Signed in, identity unverified",
        detail:
          provider === "claude"
            ? "Claude Code confirms authentication, but does not provide a canonical identity to compare."
            : "Authentication is confirmed, but a canonical account identity is unavailable.",
        tone: "warning"
      };
    case "profile-changed":
      return {
        label: "Account changed",
        detail:
          "The selected Codex profile or sign-in changed. Verify it in Codex before confirming. Confirming updates the account linked to Warmup.",
        tone: "warning"
      };
    case "ready":
      return {
        label: "Ready",
        detail:
          provider === "codex"
            ? "Codex verified the selected profile and sign-in."
            : "The configured Claude Code profile passed its authentication check.",
        tone: "success"
      };
    case "unavailable":
      return {
        label: "Unavailable",
        detail: `Warmup could not verify this profile. Review its CLI and profile settings in ${settingsPath}.`,
        tone: "danger"
      };
    case "canceled":
      return {
        label: "Check canceled",
        detail: "Start a new check when you are ready.",
        tone: "neutral"
      };
  }
}

function checkedTime(timestamp: number): string {
  if (Math.abs(timestamp) > 8.64e15) return "time unavailable";
  return new Intl.DateTimeFormat(env.locale, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(timestamp);
}

function ProviderRow({ provider }: { provider: ProviderId }) {
  const state = read(readiness.snapshot)?.providers[provider];
  const checking = read(readiness.checking)[provider];
  const error = read(readiness.checkErrors)[provider];
  const presentation = showStatus(
    provider,
    checking ? { status: "checking", checkedAt: state?.checkedAt ?? null } : state
  );
  const title = providerName[provider];

  return (
    <Box direction="column" gap="sm" padding="md" border background="card" radius="md">
      <Row align="center" justify="between" wrap>
        <Heading level={2}>{title}</Heading>
        <Badge tone={presentation.tone}>{presentation.label}</Badge>
      </Row>
      <Text>{presentation.detail}</Text>
      <Row align="center" justify="end" wrap>
        {state?.checkedAt === null || !state ? (
          <Text muted size="sm">
            Not checked yet
          </Text>
        ) : (
          <Text muted size="sm">
            Checked {checkedTime(state.checkedAt)}
          </Text>
        )}
      </Row>
      {error ? (
        <Callout tone="danger" title="Check failed" icon="error">
          <Text>{error}</Text>
        </Callout>
      ) : null}
      <Row gap="sm" wrap>
        <Button disabled={checking || state?.status === "not-configured"} onPress={() => void checkProvider(provider)}>
          {`Check ${title} readiness`}
        </Button>
        {provider === "codex" && state?.status === "profile-changed" ? (
          <Button
            tone="warning"
            variant="outline"
            disabled={checking}
            onPress={() => void checkProvider(provider, state.confirmationToken)}
          >
            Use current sign-in
          </Button>
        ) : null}
      </Row>
    </Box>
  );
}

export default function ReadinessPanel() {
  const statusLoadError = read(readiness.loadError);

  return (
    <Stack gap="md">
      <Heading level={1}>Provider readiness</Heading>
      <Text muted>Usage: unknown</Text>
      {read(readiness.loading) ? <Text muted>Loading profile status…</Text> : null}
      {statusLoadError ? (
        <Callout tone="danger" title="Status unavailable" icon="error">
          <Text>{statusLoadError}</Text>
        </Callout>
      ) : null}
      <ProviderRow provider="codex" />
      <ProviderRow provider="claude" />
    </Stack>
  );
}

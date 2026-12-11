export const providerIds = ["codex", "claude"] as const;

export type ProviderId = (typeof providerIds)[number];
export type ProfileSettings = { directory: string; executable: string };

export type ProbeResult =
  | {
      status:
        | "cli-missing"
        | "cli-unsupported"
        | "profile-unavailable"
        | "signed-out"
        | "signed-in-unverified"
        | "unavailable"
        | "canceled";
      reason?: string;
    }
  | { status: "ready"; directory: string; userId: string };

export type Provider = (profile: ProfileSettings, signal: AbortSignal) => Promise<ProbeResult>;

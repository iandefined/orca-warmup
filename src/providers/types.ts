import type { UsageReading } from "@/types/usage";

export type ProviderId = "codex" | "claude";
export type ProfileSettings = { directory: string; executable: string };

export type ProbeResult = (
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
  | { status: "ready"; directory: string; userId: string }
) & { usage?: UsageReading };

export type AuthorizeUsage = (directory: string, userId: string) => boolean;
export type Provider = (
  profile: ProfileSettings,
  signal: AbortSignal,
  authorizeUsage?: AuthorizeUsage
) => Promise<ProbeResult>;

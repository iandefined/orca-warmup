export type UsageWindow = {
  usedPercent: number | null;
  durationMinutes: number | null;
  resetsAt: number | null;
};

export type UsageBucket = {
  id: string;
  name: string | null;
  primary: UsageWindow | null;
  secondary: UsageWindow | null;
  restricted: boolean | null;
};

export type UsageReading =
  | { status: "unknown"; reason: "unsupported" | "identity-unverified" | "unavailable" }
  | {
      status: "fresh";
      source: "app-server";
      observedAt: number;
      ordinaryUsageAllowed: boolean | null;
      buckets: UsageBucket[];
    };

export type UsageState =
  | UsageReading
  | (Omit<Extract<UsageReading, { status: "fresh" }>, "status"> & { status: "stale" });

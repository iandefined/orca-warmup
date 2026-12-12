import { z } from "zod";

import type { UsageBucket, UsageReading, UsageWindow } from "@/types/usage";

const reachedType = z.enum([
  "rate_limit_reached",
  "workspace_owner_credits_depleted",
  "workspace_member_credits_depleted",
  "workspace_owner_usage_limit_reached",
  "workspace_member_usage_limit_reached"
]);
const maxBuckets = 32;
const bucketIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/i);
const windowSchema = z.object({
  usedPercent: z.number().nonnegative().nullable().catch(null),
  windowDurationMins: z.int().positive().nullable().catch(null),
  resetsAt: z.int().nonnegative().max(8.64e12).nullable().catch(null)
});
const bucketSchema = z.object({
  limitId: z.unknown().optional(),
  limitName: z
    .string()
    .trim()
    .refine((name) => name.length > 0 && name.length <= 96 && !/[\p{Cc}\p{Cf}]/u.test(name))
    .nullable()
    .catch(null),
  primary: z.unknown().optional(),
  secondary: z.unknown().optional(),
  spendControlReached: z.unknown().optional(),
  rateLimitReachedType: z.unknown().optional()
});
const usageResponseSchema = z.object({
  accountId: z.unknown().optional(),
  rateLimits: bucketSchema.nullable().catch(null),
  rateLimitsByLimitId: z.record(z.string(), z.unknown()).nullable().catch(null),
  ordinaryUsageAllowed: z.boolean().nullable().catch(null)
});

function readWindow(value: unknown): UsageWindow | null {
  const parsed = windowSchema.safeParse(value);
  if (!parsed.success) return null;
  const { usedPercent, windowDurationMins, resetsAt } = parsed.data;
  if (usedPercent === null && windowDurationMins === null && resetsAt === null) return null;
  return { usedPercent, durationMinutes: windowDurationMins, resetsAt: resetsAt === null ? null : resetsAt * 1000 };
}

function readBucket(id: unknown, value: z.infer<typeof bucketSchema>): UsageBucket | null {
  const parsedId = bucketIdSchema.safeParse(id);
  if (!parsedId.success) return null;
  const primary = readWindow(value.primary);
  const secondary = readWindow(value.secondary);
  const restricted =
    value.spendControlReached === true || reachedType.safeParse(value.rateLimitReachedType).success ? true : null;
  if (!primary && !secondary && restricted === null && value.primary !== null && value.secondary !== null) {
    return null;
  }

  return { id: parsedId.data, name: value.limitName, primary, secondary, restricted };
}

export function readUsage(response: unknown, workspaceId: string, observedAt: number): UsageReading {
  const parsedResponse = usageResponseSchema.safeParse(response);
  if (!parsedResponse.success) return { status: "unknown", reason: "unavailable" };
  const body = parsedResponse.data;
  // The App Server's custom usage provider path supplies no account ID.
  if (body.accountId !== workspaceId) return { status: "unknown", reason: "identity-unverified" };

  const buckets = new Map<string, UsageBucket>();
  const { rateLimits, rateLimitsByLimitId, ordinaryUsageAllowed } = body;
  if (rateLimits) {
    const legacy = readBucket(rateLimits.limitId ?? "codex", rateLimits);
    if (legacy) buckets.set(legacy.id, legacy);
  }
  if (rateLimitsByLimitId) {
    for (const [id, rawValue] of Object.entries(rateLimitsByLimitId)) {
      if (buckets.size >= maxBuckets && id !== "codex" && !buckets.has(id)) continue;
      const raw = bucketSchema.safeParse(rawValue);
      if (!raw.success || (raw.data.limitId != null && raw.data.limitId !== id)) continue;
      const bucket = readBucket(id, raw.data);
      if (bucket) buckets.set(id, bucket);
    }
  }

  if (buckets.size === 0 && ordinaryUsageAllowed === null) return { status: "unknown", reason: "unavailable" };
  const codex = buckets.get("codex");
  buckets.delete("codex");
  const limitedBuckets = codex ? [codex, ...buckets.values()] : [...buckets.values()];

  return {
    status: "fresh",
    source: "app-server",
    observedAt,
    ordinaryUsageAllowed,
    buckets: limitedBuckets.slice(0, maxBuckets)
  };
}

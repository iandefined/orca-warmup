import { z } from "zod";

const agentViewSchema = z.object({
  enabled: z.boolean(),
  visible: z.boolean(),
  label: z.string(),
  tone: z.enum(["neutral", "success", "warning"]),
  fiveHour: z.number().nonnegative().nullable(),
  weekly: z.number().nonnegative().nullable()
});

export const agentsViewSchema = z.object({ codex: agentViewSchema, claude: agentViewSchema });
export const manualCheckSchema = z.object({ hasVisibleProvider: z.boolean() });

export type AgentView = z.infer<typeof agentViewSchema>;
export type AgentsView = z.infer<typeof agentsViewSchema>;
export type ManualCheckResult = z.infer<typeof manualCheckSchema>;

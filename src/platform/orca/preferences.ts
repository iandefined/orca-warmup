import { z } from "zod";

import { providerSettings } from "@/constants/preferences";

export const providerPreferenceSchema = z.object({
  provider: z.enum(["codex", "claude"]),
  enabled: z.boolean()
});

export type ProviderPreference = z.infer<typeof providerPreferenceSchema>;

const enabledByDefault = z.boolean().catch(true);

export function readProviderPreferences(settings: Record<string, unknown>) {
  return {
    codex: enabledByDefault.parse(settings[providerSettings.codex]),
    claude: enabledByDefault.parse(settings[providerSettings.claude])
  };
}

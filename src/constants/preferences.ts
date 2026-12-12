export const intervalSetting = "codexIntervalMinutes";
export const providerSettings = { codex: "codexEnabled", claude: "claudeEnabled" } as const;
export const warmUpInterval = { minimum: 1, maximum: 1440, default: 5 } as const;

import type { AgentsView, ManualCheckResult } from "@/types/agents-view";

import type { ProviderPreference } from "./preferences";

declare module "orca" {
  interface PluginRequests {
    "warmup.agents": { output: AgentsView };
    "warmup.claudeAccess": { output: boolean };
    "warmup.check": { output: ManualCheckResult };
    "warmup.setProvider": { input: ProviderPreference; output: null };
  }

  interface PluginPanelEvents {
    "warmup.agentsChanged": AgentsView;
  }
}

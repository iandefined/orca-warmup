import type { CheckInput, ReadinessSnapshot } from "@/contracts/readiness";

declare module "orca" {
  interface PluginRequests {
    "warmup.state": { output: ReadinessSnapshot };
    "warmup.check": { input: CheckInput; output: ReadinessSnapshot };
  }

  interface PluginPanelEvents {
    "warmup.changed": ReadinessSnapshot;
  }
}

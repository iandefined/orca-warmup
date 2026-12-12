import { homedir } from "node:os";
import { join } from "node:path";

import type { ProfileSettings, ProviderId } from "@/providers/types";

export function defaultProfiles(home = homedir()): Record<ProviderId, ProfileSettings> {
  return {
    codex: { directory: join(home, ".codex"), executable: "" },
    claude: { directory: join(home, ".claude"), executable: "" }
  };
}

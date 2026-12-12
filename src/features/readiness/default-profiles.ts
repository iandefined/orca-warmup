import { homedir } from "node:os";
import { win32 } from "node:path";

import type { ProfileSettings, ProviderId } from "@/providers/types";

export function defaultProfiles(home = homedir()): Record<ProviderId, ProfileSettings> {
  return {
    codex: { directory: win32.join(home, ".codex"), executable: "" },
    claude: { directory: win32.join(home, ".claude"), executable: "" }
  };
}

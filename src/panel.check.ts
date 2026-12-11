import { defineCheck } from "orca/testing";

import type { ReadinessSnapshot } from "@/contracts/readiness";

const emptyProfiles: ReadinessSnapshot = {
  session: "42d9e070-473b-4a2e-a64d-738e55728c6e",
  revision: 1,
  providers: {
    codex: { status: "not-configured", checkedAt: null },
    claude: { status: "not-configured", checkedAt: null }
  }
};

const mixedProfiles: ReadinessSnapshot = {
  session: "e53906bf-7931-4d2e-8c9e-d65526b48d83",
  revision: 4,
  providers: {
    codex: {
      status: "profile-changed",
      checkedAt: 1797012300000,
      confirmationToken: "42d9e070-473b-4a2e-a64d-738e55728c6e"
    },
    claude: { status: "signed-in-unverified", checkedAt: 1797012000000 }
  }
};

export default defineCheck({
  emptyProfiles: {
    requests: {
      "warmup.state": emptyProfiles,
      "warmup.check": emptyProfiles
    }
  },
  mixedProfiles: {
    requests: {
      "warmup.state": mixedProfiles,
      "warmup.check": mixedProfiles
    }
  }
});

import { config } from "zod";

config({ jitless: true });
const { mountAgents } = await import("./panel");
mountAgents(orca, document);

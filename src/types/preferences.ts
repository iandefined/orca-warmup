import { z } from "zod";

import { warmUpInterval } from "@/constants/preferences";

export const warmUpIntervalSchema = z.int().min(warmUpInterval.minimum).max(warmUpInterval.maximum);

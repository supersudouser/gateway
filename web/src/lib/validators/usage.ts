import { z } from "zod";

export const usageRangeSchema = z.enum(["24h", "7d", "30d"]);

export type UsageRangeInput = z.infer<typeof usageRangeSchema>;

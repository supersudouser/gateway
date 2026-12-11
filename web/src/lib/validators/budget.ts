import { z } from "zod";

import {
  BUDGET_PERIODS,
  DEFAULT_BUDGET_THRESHOLDS,
  MAX_BUDGET_LIMIT,
  MAX_BUDGET_THRESHOLDS,
} from "@/lib/budget";

const warningThreshold = z.number().int().min(1).max(99);

/**
 * Strict budget payload. `metric` is pinned to `requests` for v1; `.strict()`
 * rejects anything else so a future metric cannot be enabled by accident.
 */
export const updateBudgetSchema = z
  .object({
    enabled: z.boolean(),
    period: z.enum(BUDGET_PERIODS),
    metric: z.literal("requests").default("requests"),
    limitValue: z
      .number({ required_error: "Limit is required." })
      .int("Limit must be a whole number.")
      .min(1, "Limit must be at least 1.")
      .max(MAX_BUDGET_LIMIT, `Limit must be at most ${MAX_BUDGET_LIMIT}.`),
    warningThresholds: z
      .array(warningThreshold)
      .max(MAX_BUDGET_THRESHOLDS, `At most ${MAX_BUDGET_THRESHOLDS} thresholds.`)
      .refine(
        (values) => new Set(values).size === values.length,
        "Warning thresholds must be unique.",
      )
      .default([...DEFAULT_BUDGET_THRESHOLDS]),
  })
  .strict();

export type UpdateBudgetInput = z.infer<typeof updateBudgetSchema>;

import { z } from "zod";

import { DLP_ENTITY_IDS } from "@/lib/dlp-entities";

export const dlpActionSchema = z.enum(["redact", "block"]);
export const dlpEntitySchema = z.enum(DLP_ENTITY_IDS);

/**
 * Note: `promptInjectionAlwaysBlock` is intentionally NOT accepted here.
 * `.strict()` rejects attempts to disable it; the service always forces
 * PROMPT_INJECTION into the stored entity list.
 */
export const updateDlpPolicySchema = z
  .object({
    action: dlpActionSchema,
    confidenceThreshold: z
      .number({ required_error: "Confidence threshold is required." })
      .min(0, "Threshold must be between 0 and 1.")
      .max(1, "Threshold must be between 0 and 1."),
    entities: z
      .array(dlpEntitySchema)
      .max(DLP_ENTITY_IDS.length, "Too many entities selected.")
      .default([]),
  })
  .strict();

export type UpdateDlpPolicyInput = z.infer<typeof updateDlpPolicySchema>;

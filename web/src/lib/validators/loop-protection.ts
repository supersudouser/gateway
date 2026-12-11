import { z } from "zod";

import {
  FINGERPRINT_DIMENSIONS,
  LOOP_ACTIONS,
  LOOP_LIMITS,
} from "@/lib/loop-protection";

const allowlistModel = z
  .string()
  .trim()
  .min(LOOP_LIMITS.allowlistModelLength.min)
  .max(LOOP_LIMITS.allowlistModelLength.max);

/**
 * Strict loop-protection payload. `.strict()` rejects unknown keys so a future
 * scope or bypass field cannot be enabled by accident.
 */
export const updateLoopProtectionSchema = z
  .object({
    enabled: z.boolean(),
    windowSeconds: z
      .number()
      .int("Window must be a whole number of seconds.")
      .min(LOOP_LIMITS.windowSeconds.min)
      .max(LOOP_LIMITS.windowSeconds.max),
    repeatThreshold: z
      .number()
      .int("Repeat threshold must be a whole number.")
      .min(LOOP_LIMITS.repeatThreshold.min)
      .max(LOOP_LIMITS.repeatThreshold.max),
    action: z.enum(LOOP_ACTIONS),
    cooldownSeconds: z
      .number()
      .int("Cooldown must be a whole number of seconds.")
      .min(LOOP_LIMITS.cooldownSeconds.min)
      .max(LOOP_LIMITS.cooldownSeconds.max)
      .optional(),
    fingerprintDimensions: z
      .array(z.enum(FINGERPRINT_DIMENSIONS))
      .min(1, "Select at least one fingerprint dimension.")
      .max(
        FINGERPRINT_DIMENSIONS.length,
        `At most ${FINGERPRINT_DIMENSIONS.length} dimensions.`,
      )
      .refine(
        (values) => new Set(values).size === values.length,
        "Fingerprint dimensions must be unique.",
      ),
    allowlistModels: z
      .array(allowlistModel)
      .max(LOOP_LIMITS.allowlistModels, `At most ${LOOP_LIMITS.allowlistModels} models.`)
      .refine(
        (values) => new Set(values.map((value) => value.toLowerCase())).size === values.length,
        "Allowlist models must be unique.",
      )
      .default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.action === "cooldown" && value.cooldownSeconds === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cooldownSeconds"],
        message: "Cooldown seconds are required for the cooldown action.",
      });
    }
  });

export type UpdateLoopProtectionInput = z.infer<typeof updateLoopProtectionSchema>;

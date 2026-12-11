import { z } from "zod";

import { PROVIDER_IDS } from "@/lib/providers";

export const providerIdSchema = z.enum(PROVIDER_IDS);

export const updateProviderCredentialSchema = z
  .object({
    provider: providerIdSchema,
    apiKey: z
      .string()
      .trim()
      .min(8, "API key is too short.")
      .max(512, "API key is too long.")
      .optional(),
    defaultModel: z
      .string()
      .trim()
      .min(1, "Default model is required.")
      .max(120, "Default model is too long.")
      .optional(),
    status: z.enum(["active", "disabled"]).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.apiKey !== undefined ||
      value.defaultModel !== undefined ||
      value.status !== undefined,
    { message: "Provide an API key, default model, or status." },
  );

export type UpdateProviderCredentialInput = z.infer<typeof updateProviderCredentialSchema>;

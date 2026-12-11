import { z } from "zod";

export const createOrganizationSchema = z
  .object({
    name: z
      .string({ required_error: "Organization name is required." })
      .trim()
      .min(1, "Organization name is required.")
      .max(100, "Organization name is too long."),
  })
  .strict();

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

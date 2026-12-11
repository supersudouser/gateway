import { z } from "zod";

export const createGatewayKeySchema = z
  .object({
    name: z
      .string({ required_error: "Key name is required." })
      .trim()
      .min(1, "Key name is required.")
      .max(100, "Key name is too long."),
  })
  .strict();

export type CreateGatewayKeyInput = z.infer<typeof createGatewayKeySchema>;

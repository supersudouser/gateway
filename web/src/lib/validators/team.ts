import { z } from "zod";

export const createTeamSchema = z
  .object({
    orgId: z
      .string({ required_error: "Organization is required." })
      .min(1, "Organization is required.")
      .max(64),
    name: z
      .string({ required_error: "Team name is required." })
      .trim()
      .min(1, "Team name is required.")
      .max(100, "Team name is too long."),
  })
  .strict();

export type CreateTeamInput = z.infer<typeof createTeamSchema>;

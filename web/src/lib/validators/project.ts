import { z } from "zod";

export const projectEnvironmentSchema = z.enum(["dev", "staging", "prod"]);

export const createProjectSchema = z
  .object({
    orgId: z.string({ required_error: "Organization is required." }).min(1, "Organization is required.").max(64),
    name: z
      .string({ required_error: "Project name is required." })
      .trim()
      .min(1, "Project name is required.")
      .max(100, "Project name is too long."),
    environment: projectEnvironmentSchema.default("dev"),
    teamId: z.string().min(1, "Team id is invalid.").max(64).optional(),
  })
  .strict();

export type ProjectEnvironment = z.infer<typeof projectEnvironmentSchema>;
export type CreateProjectInput = z.infer<typeof createProjectSchema>;

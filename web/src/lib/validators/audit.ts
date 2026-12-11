import { z } from "zod";

import { AUDIT_OUTCOMES } from "@/lib/audit-outcomes";

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null));

const optionalLatency = z.number().int().min(0).max(600_000).nullable().optional();

export const auditIngestEventSchema = z
  .object({
    projectId: z.string().min(1).max(64),
    requestId: z.string().trim().min(1).max(128),
    apiKeyId: z.string().min(1).max(64).nullable().optional(),
    provider: optionalTrimmed(50),
    model: optionalTrimmed(120),
    outcome: z.enum(AUDIT_OUTCOMES),
    statusCode: z.number().int().min(100).max(599),
    piiDetected: z.boolean().default(false),
    dlpAction: z.enum(["redact", "block", "detect", "none"]).nullable().optional(),
    violationCount: z.number().int().min(0).max(10_000).default(0),
    entityTypes: z.array(z.string().trim().min(1).max(64)).max(50).default([]),
    latencyMs: optionalLatency,
    dlpLatencyMs: optionalLatency,
    upstreamLatencyMs: optionalLatency,
    errorCode: optionalTrimmed(80),
    budgetPeriod: z.enum(["hourly", "daily", "monthly"]).nullable().optional(),
    budgetLimit: z.number().int().min(1).max(10_000_000).nullable().optional(),
    budgetUsed: z.number().int().min(0).max(10_000_000).nullable().optional(),
    loopFingerprint: z
      .string()
      .trim()
      .regex(/^[0-9a-fA-F]{1,64}$/, "Fingerprint must be a hex hash.")
      .nullable()
      .optional(),
    loopAction: z.enum(["block", "cooldown"]).nullable().optional(),
    loopRepeatCount: z.number().int().min(0).max(1_000_000).nullable().optional(),
    loopWindowSeconds: z.number().int().min(1).max(86_400).nullable().optional(),
    loopCooldownUntil: z.string().datetime({ offset: true }).nullable().optional(),
    createdAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

// Internal, server-to-server payload. Raw prompt/response content is not part
// of this schema and is rejected by `.strict()`.
export const auditIngestSchema = z
  .object({
    events: z.array(auditIngestEventSchema).min(1).max(100),
  })
  .strict();

export type AuditIngestEventInput = z.infer<typeof auditIngestEventSchema>;
export type AuditIngestInput = z.infer<typeof auditIngestSchema>;

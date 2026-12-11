import { createHash, timingSafeEqual } from "node:crypto";

import { Prisma } from "@prisma/client";

import type { AuditOutcome } from "@/lib/audit-outcomes";
import type { AuditFilters } from "@/lib/audit-query";

export const MAX_AUDIT_EXPORT_ROWS = 10_000;
const MIN_INGEST_SECRET_LENGTH = 16;

export type AuditEventView = {
  id: string;
  requestId: string;
  apiKeyId: string | null;
  apiKeyMasked: string | null;
  provider: string | null;
  model: string | null;
  outcome: AuditOutcome;
  statusCode: number;
  piiDetected: boolean;
  dlpAction: string | null;
  violationCount: number;
  entityTypes: string[];
  latencyMs: number | null;
  dlpLatencyMs: number | null;
  upstreamLatencyMs: number | null;
  errorCode: string | null;
  budgetPeriod: string | null;
  budgetLimit: number | null;
  budgetUsed: number | null;
  loopFingerprint: string | null;
  loopAction: string | null;
  loopRepeatCount: number | null;
  loopWindowSeconds: number | null;
  loopCooldownUntil: string | null;
  createdAt: string;
};

export type AuditEventRecord = {
  id: string;
  requestId: string;
  apiKeyId: string | null;
  provider: string | null;
  model: string | null;
  outcome: AuditOutcome;
  statusCode: number;
  piiDetected: boolean;
  dlpAction: string | null;
  violationCount: number;
  entityTypesJson: Prisma.JsonValue;
  latencyMs: number | null;
  dlpLatencyMs: number | null;
  upstreamLatencyMs: number | null;
  errorCode: string | null;
  budgetPeriod: string | null;
  budgetLimit: number | null;
  budgetUsed: number | null;
  loopFingerprint: string | null;
  loopAction: string | null;
  loopRepeatCount: number | null;
  loopWindowSeconds: number | null;
  loopCooldownUntil: Date | null;
  createdAt: Date;
  apiKey: { maskedKey: string } | null;
};

export const auditEventInclude = {
  apiKey: { select: { maskedKey: true } },
} satisfies Prisma.AuditEventInclude;

/** Build a Prisma filter scoped to one project. Never trusts org from input. */
export function buildAuditWhere(
  projectId: string,
  filters: AuditFilters,
): Prisma.AuditEventWhereInput {
  const where: Prisma.AuditEventWhereInput = { projectId };

  const createdAt: Prisma.DateTimeFilter = {};
  if (filters.from) {
    const from = new Date(
      /^\d{4}-\d{2}-\d{2}$/.test(filters.from)
        ? `${filters.from}T00:00:00.000Z`
        : filters.from,
    );
    if (!Number.isNaN(from.getTime())) {
      createdAt.gte = from;
    }
  }
  if (filters.to) {
    const to = new Date(
      /^\d{4}-\d{2}-\d{2}$/.test(filters.to)
        ? `${filters.to}T23:59:59.999Z`
        : filters.to,
    );
    if (!Number.isNaN(to.getTime())) {
      createdAt.lte = to;
    }
  }
  if (Object.keys(createdAt).length > 0) {
    where.createdAt = createdAt;
  }

  if (filters.outcome) where.outcome = filters.outcome;
  if (filters.provider) where.provider = filters.provider;
  if (filters.model) where.model = { contains: filters.model, mode: "insensitive" };
  if (filters.requestId) where.requestId = filters.requestId;
  if (filters.statusCode) where.statusCode = filters.statusCode;
  if (filters.entityType) where.entityTypesJson = { array_contains: filters.entityType };

  return where;
}

function readEntityTypes(value: Prisma.JsonValue): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const unique = new Set<string>();
  for (const item of value) {
    if (typeof item === "string" && item.length > 0 && item.length <= 64) {
      unique.add(item);
    }
  }

  return [...unique].sort().slice(0, 50);
}

export function serializeAuditEvent(event: AuditEventRecord): AuditEventView {
  return {
    id: event.id,
    requestId: event.requestId,
    apiKeyId: event.apiKeyId,
    apiKeyMasked: event.apiKey?.maskedKey ?? null,
    provider: event.provider,
    model: event.model,
    outcome: event.outcome,
    statusCode: event.statusCode,
    piiDetected: event.piiDetected,
    dlpAction: event.dlpAction,
    violationCount: event.violationCount,
    entityTypes: readEntityTypes(event.entityTypesJson),
    latencyMs: event.latencyMs,
    dlpLatencyMs: event.dlpLatencyMs,
    upstreamLatencyMs: event.upstreamLatencyMs,
    errorCode: event.errorCode,
    budgetPeriod: event.budgetPeriod,
    budgetLimit: event.budgetLimit,
    budgetUsed: event.budgetUsed,
    loopFingerprint: event.loopFingerprint,
    loopAction: event.loopAction,
    loopRepeatCount: event.loopRepeatCount,
    loopWindowSeconds: event.loopWindowSeconds,
    loopCooldownUntil: event.loopCooldownUntil?.toISOString() ?? null,
    createdAt: event.createdAt.toISOString(),
  };
}

export const AUDIT_CSV_COLUMNS = [
  "created_at",
  "request_id",
  "api_key_id",
  "api_key_masked",
  "provider",
  "model",
  "outcome",
  "status_code",
  "pii_detected",
  "dlp_action",
  "violation_count",
  "entity_types",
  "latency_ms",
  "dlp_latency_ms",
  "upstream_latency_ms",
  "error_code",
  "budget_period",
  "budget_limit",
  "budget_used",
  "loop_fingerprint",
  "loop_action",
  "loop_repeat_count",
  "loop_window_seconds",
  "loop_cooldown_until",
] as const;

function sanitizeMetadataValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").slice(0, 300);
}

/**
 * Escape a CSV cell and neutralise spreadsheet formula injection for values
 * that begin with =, +, -, or @.
 */
export function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }

  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

function auditFilterSummary(filters: AuditFilters): string {
  const parts: string[] = [];
  if (filters.from) parts.push(`from=${filters.from}`);
  if (filters.to) parts.push(`to=${filters.to}`);
  if (filters.outcome) parts.push(`outcome=${filters.outcome}`);
  if (filters.provider) parts.push(`provider=${filters.provider}`);
  if (filters.model) parts.push(`model=${filters.model}`);
  if (filters.requestId) parts.push(`request_id=${filters.requestId}`);
  if (filters.entityType) parts.push(`entity_type=${filters.entityType}`);
  if (filters.statusCode) parts.push(`status_code=${filters.statusCode}`);
  return parts.length > 0 ? parts.join("; ") : "none";
}

export type AuditCsvInput = {
  project: { id: string; name: string };
  filters: AuditFilters;
  generatedAt: Date;
  totalMatching: number;
  events: AuditEventView[];
};

/** CSV with a metadata preamble, then one row per event. Metadata only. */
export function buildAuditCsv(input: AuditCsvInput): string {
  const metadata = [
    "# Occludra Cloud audit export",
    `# Project: ${sanitizeMetadataValue(input.project.name)} (${input.project.id})`,
    `# Generated: ${input.generatedAt.toISOString()}`,
    `# Filters: ${sanitizeMetadataValue(auditFilterSummary(input.filters))}`,
    `# Rows: ${input.events.length} of ${input.totalMatching} matching`,
  ];

  const header = AUDIT_CSV_COLUMNS.join(",");
  const rows = input.events.map((event) =>
    [
      event.createdAt,
      event.requestId,
      event.apiKeyId,
      event.apiKeyMasked,
      event.provider,
      event.model,
      event.outcome,
      event.statusCode,
      event.piiDetected,
      event.dlpAction,
      event.violationCount,
      event.entityTypes.join("|"),
      event.latencyMs,
      event.dlpLatencyMs,
      event.upstreamLatencyMs,
      event.errorCode,
      event.budgetPeriod,
      event.budgetLimit,
      event.budgetUsed,
      event.loopFingerprint,
      event.loopAction,
      event.loopRepeatCount,
      event.loopWindowSeconds,
      event.loopCooldownUntil,
    ]
      .map(csvCell)
      .join(","),
  );

  return [...metadata, header, ...rows].join("\r\n") + "\r\n";
}

export function buildAuditFilename(
  projectName: string,
  filters: AuditFilters,
  extension: "csv" | "json",
): string {
  const slug =
    projectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "project";
  const from = filters.from?.slice(0, 10) || "start";
  const to = filters.to?.slice(0, 10) || "latest";

  return `audit-${slug}-${from}-to-${to}.${extension}`;
}

export function isAuditIngestConfigured(): boolean {
  const secret = process.env.AUDIT_INGEST_SECRET?.trim();
  return typeof secret === "string" && secret.length >= MIN_INGEST_SECRET_LENGTH;
}

/**
 * Constant-time check of the server-to-server ingestion secret. The secret is
 * never sent to the browser and ingestion is disabled if it is unset/short.
 */
export function verifyAuditIngestSecret(provided: string | null | undefined): boolean {
  const expected = process.env.AUDIT_INGEST_SECRET?.trim();
  if (!expected || expected.length < MIN_INGEST_SECRET_LENGTH || !provided) {
    return false;
  }

  const providedHash = createHash("sha256").update(provided).digest();
  const expectedHash = createHash("sha256").update(expected).digest();
  return timingSafeEqual(providedHash, expectedHash);
}

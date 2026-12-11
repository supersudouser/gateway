import { Prisma, type AuditOutcome } from "@prisma/client";

import {
  auditEventInclude,
  serializeAuditEvent,
  type AuditEventView,
} from "@/lib/audit";
import { isAuditOutcome } from "@/lib/audit-outcomes";
import { prisma } from "@/lib/db";
import {
  buildUsageSeries,
  buildUsageWindow,
  emptyOutcomeCounts,
  summarizeOutcomeCounts,
  USAGE_BUCKET_SQL_FORMAT,
  type RawUsageBucket,
  type UsageBreakdownRow,
  type UsageRange,
  type UsageSummary,
  type UsageWindow,
} from "@/lib/usage";

import { loadBudgetUsage } from "./budgets";
import { requireProjectRole } from "./project-access";

const ENTITY_LIMIT = 6;
const PROVIDER_LIMIT = 8;
const MODEL_LIMIT = 5;
const RECENT_EVENT_LIMIT = 10;

function roundOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value)
    : null;
}

function sanitizeLabel(value: string, fallback: string): string {
  const trimmed = value.trim().slice(0, 80);
  return trimmed.length > 0 ? trimmed : fallback;
}

async function loadSeriesRows(
  projectId: string,
  window: UsageWindow,
): Promise<RawUsageBucket[]> {
  const bucketFormat = USAGE_BUCKET_SQL_FORMAT[window.bucket];

  const rows = await prisma.$queryRaw<
    { bucket: string; outcome: string; count: number }[]
  >(Prisma.sql`
    SELECT
      to_char(date_trunc(${window.bucket}::text, created_at), ${bucketFormat}::text) AS bucket,
      outcome::text AS outcome,
      COUNT(*)::int AS count
    FROM "audit_events"
    WHERE "project_id" = ${projectId}
      AND "created_at" >= ${window.from}
      AND "created_at" <= ${window.to}
    GROUP BY 1, 2
    ORDER BY 1 ASC
  `);

  return rows
    .filter((row) => isAuditOutcome(row.outcome))
    .map((row) => ({
      bucket: row.bucket,
      outcome: row.outcome as AuditOutcome,
      count: Number(row.count),
    }));
}

async function loadTopEntities(
  projectId: string,
  window: UsageWindow,
): Promise<UsageBreakdownRow[]> {
  const rows = await prisma.$queryRaw<{ entity: string; count: number }[]>(
    Prisma.sql`
      SELECT entity, COUNT(*)::int AS count
      FROM "audit_events",
           jsonb_array_elements_text("entity_types_json") AS entity
      WHERE "project_id" = ${projectId}
        AND "created_at" >= ${window.from}
        AND "created_at" <= ${window.to}
      GROUP BY entity
      ORDER BY count DESC, entity ASC
      LIMIT ${ENTITY_LIMIT}
    `,
  );

  return rows.map((row) => ({
    label: sanitizeLabel(row.entity, "UNKNOWN"),
    count: Number(row.count),
  }));
}

/**
 * Aggregate dashboard metrics for one project. Authorization is enforced here
 * so both the API route and the server-rendered page share the same check.
 */
export async function getProjectUsage(
  userId: string,
  projectId: string,
  range: UsageRange,
  now: Date = new Date(),
): Promise<UsageSummary> {
  await requireProjectRole(userId, projectId, "viewer");

  const window = buildUsageWindow(range, now);
  const where: Prisma.AuditEventWhereInput = {
    projectId,
    createdAt: { gte: window.from, lte: window.to },
  };

  const [
    outcomeRows,
    latencyAverages,
    seriesRows,
    entityRows,
    providerRows,
    modelRows,
    recentRows,
    activeKeys,
    activeProviders,
    policy,
    budget,
  ] = await Promise.all([
    prisma.auditEvent.groupBy({
      by: ["outcome"],
      where,
      _count: { _all: true },
      _sum: { violationCount: true },
    }),
    prisma.auditEvent.aggregate({
      where,
      _avg: {
        latencyMs: true,
        dlpLatencyMs: true,
        upstreamLatencyMs: true,
      },
    }),
    loadSeriesRows(projectId, window),
    loadTopEntities(projectId, window),
    prisma.auditEvent.groupBy({
      by: ["provider"],
      where,
      _count: { _all: true },
      orderBy: { _count: { provider: "desc" } },
      take: PROVIDER_LIMIT,
    }),
    prisma.auditEvent.groupBy({
      by: ["model"],
      where: { ...where, model: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { model: "desc" } },
      take: MODEL_LIMIT,
    }),
    prisma.auditEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: RECENT_EVENT_LIMIT,
      include: auditEventInclude,
    }),
    prisma.gatewayApiKey.count({
      where: { projectId, status: "active" },
    }),
    prisma.providerCredential.count({
      where: { projectId, status: "active" },
    }),
    prisma.dlpPolicy.findUnique({
      where: { projectId },
      select: { id: true },
    }),
    loadBudgetUsage(projectId, now),
  ]);

  const counts = emptyOutcomeCounts();
  let violations = 0;
  for (const row of outcomeRows) {
    counts[row.outcome] = row._count._all;
    violations += row._sum.violationCount ?? 0;
  }

  const recentEvents: AuditEventView[] = recentRows.map(serializeAuditEvent);

  return {
    range,
    window: {
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      bucket: window.bucket,
    },
    totals: {
      ...summarizeOutcomeCounts(counts),
      violations,
      avgLatencyMs: roundOrNull(latencyAverages._avg.latencyMs),
      avgDlpLatencyMs: roundOrNull(latencyAverages._avg.dlpLatencyMs),
      avgUpstreamLatencyMs: roundOrNull(latencyAverages._avg.upstreamLatencyMs),
    },
    series: buildUsageSeries(window, seriesRows),
    entities: entityRows,
    providers: providerRows.map((row) => ({
      label: row.provider ? sanitizeLabel(row.provider, "unknown") : "unknown",
      count: row._count._all,
    })),
    models: modelRows.map((row) => ({
      label: row.model ? sanitizeLabel(row.model, "unknown") : "unknown",
      count: row._count._all,
    })),
    recentEvents,
    setup: {
      activeKeys,
      activeProviders,
      hasPolicy: policy !== null,
    },
    budget,
  };
}

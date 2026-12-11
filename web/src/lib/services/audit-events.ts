import { prisma } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import type { AuditIngestInput } from "@/lib/validators/audit";
import {
  MAX_AUDIT_EXPORT_ROWS,
  auditEventInclude,
  buildAuditWhere,
  serializeAuditEvent,
  type AuditEventView,
} from "@/lib/audit";
import type { AuditFilters } from "@/lib/audit-query";

import { requireProjectRole } from "./project-access";

export type AuditListResult = {
  events: AuditEventView[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
};

export async function listAuditEventsForUser(
  userId: string,
  projectId: string,
  filters: AuditFilters,
): Promise<AuditListResult> {
  await requireProjectRole(userId, projectId, "viewer");

  const where = buildAuditWhere(projectId, filters);

  const [total, rows] = await Promise.all([
    prisma.auditEvent.count({ where }),
    prisma.auditEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (filters.page - 1) * filters.limit,
      take: filters.limit,
      include: auditEventInclude,
    }),
  ]);

  return {
    events: rows.map(serializeAuditEvent),
    total,
    page: filters.page,
    pageSize: filters.limit,
    hasMore: filters.page * filters.limit < total,
  };
}

export type AuditExportResult = {
  project: { id: string; name: string };
  totalMatching: number;
  truncated: boolean;
  events: AuditEventView[];
};

/** Export is capped server-side; callers never get an unbounded result set. */
export async function exportAuditEventsForUser(
  userId: string,
  projectId: string,
  filters: AuditFilters,
): Promise<AuditExportResult> {
  const context = await requireProjectRole(userId, projectId, "viewer");
  const where = buildAuditWhere(projectId, filters);

  const [totalMatching, rows] = await Promise.all([
    prisma.auditEvent.count({ where }),
    prisma.auditEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MAX_AUDIT_EXPORT_ROWS,
      include: auditEventInclude,
    }),
  ]);

  return {
    project: { id: context.project.id, name: context.project.name },
    totalMatching,
    truncated: totalMatching > MAX_AUDIT_EXPORT_ROWS,
    events: rows.map(serializeAuditEvent),
  };
}

export type AuditIngestResult = {
  received: number;
  accepted: number;
};

/**
 * Append-only ingestion used by the data plane. Org ids are derived from the
 * project server-side; api key ids must belong to the same project. Duplicate
 * (project, request id) pairs are ignored, making retries safe.
 */
export async function ingestAuditEvents(input: AuditIngestInput): Promise<AuditIngestResult> {
  const projectIds = [...new Set(input.events.map((event) => event.projectId))];
  const projects = await prisma.project.findMany({
    where: { id: { in: projectIds } },
    select: { id: true, orgId: true },
  });
  const projectMap = new Map(projects.map((project) => [project.id, project]));

  for (const projectId of projectIds) {
    if (!projectMap.has(projectId)) {
      throw new ValidationError("Audit payload references an unknown project.");
    }
  }

  const apiKeyIds = [
    ...new Set(
      input.events
        .map((event) => event.apiKeyId)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  const apiKeys =
    apiKeyIds.length > 0
      ? await prisma.gatewayApiKey.findMany({
          where: { id: { in: apiKeyIds } },
          select: { id: true, projectId: true },
        })
      : [];
  const apiKeyMap = new Map(apiKeys.map((key) => [key.id, key]));

  const data = input.events.map((event) => {
    const project = projectMap.get(event.projectId);
    if (!project) {
      throw new ValidationError("Audit payload references an unknown project.");
    }

    if (event.apiKeyId) {
      const apiKey = apiKeyMap.get(event.apiKeyId);
      if (!apiKey || apiKey.projectId !== event.projectId) {
        throw new ValidationError(
          "Audit payload references an API key that does not belong to the project.",
        );
      }
    }

    return {
      orgId: project.orgId,
      projectId: event.projectId,
      requestId: event.requestId,
      apiKeyId: event.apiKeyId ?? null,
      provider: event.provider ?? null,
      model: event.model ?? null,
      outcome: event.outcome,
      statusCode: event.statusCode,
      piiDetected: event.piiDetected,
      dlpAction: event.dlpAction ?? null,
      violationCount: event.violationCount,
      entityTypesJson: [...new Set(event.entityTypes)].sort(),
      latencyMs: event.latencyMs ?? null,
      dlpLatencyMs: event.dlpLatencyMs ?? null,
      upstreamLatencyMs: event.upstreamLatencyMs ?? null,
      errorCode: event.errorCode ?? null,
      budgetPeriod: event.budgetPeriod ?? null,
      budgetLimit: event.budgetLimit ?? null,
      budgetUsed: event.budgetUsed ?? null,
      loopFingerprint: event.loopFingerprint ?? null,
      loopAction: event.loopAction ?? null,
      loopRepeatCount: event.loopRepeatCount ?? null,
      loopWindowSeconds: event.loopWindowSeconds ?? null,
      loopCooldownUntil: event.loopCooldownUntil
        ? new Date(event.loopCooldownUntil)
        : null,
      createdAt: event.createdAt ? new Date(event.createdAt) : new Date(),
    };
  });

  const result = await prisma.auditEvent.createMany({ data, skipDuplicates: true });

  return { received: input.events.length, accepted: result.count };
}

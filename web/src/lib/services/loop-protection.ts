import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import {
  DEFAULT_FINGERPRINT_DIMENSIONS,
  LOOP_DEFAULTS,
  LOOP_LIMITS,
  groupLoopIncidents,
  isFingerprintDimension,
  isLoopAction,
  type FingerprintDimension,
  type LoopConfigView,
  type LoopIncidentSource,
  type LoopSummary,
} from "@/lib/loop-protection";
import { buildUsageWindow, type UsageRange } from "@/lib/usage";
import type { UpdateLoopProtectionInput } from "@/lib/validators/loop-protection";

import { requireProjectRole } from "./project-access";

const DEFAULT_CONFIG: LoopConfigView = {
  enabled: LOOP_DEFAULTS.enabled,
  windowSeconds: LOOP_DEFAULTS.windowSeconds,
  repeatThreshold: LOOP_DEFAULTS.repeatThreshold,
  action: LOOP_DEFAULTS.action,
  cooldownSeconds: LOOP_DEFAULTS.cooldownSeconds,
  fingerprintDimensions: [...DEFAULT_FINGERPRINT_DIMENSIONS],
  allowlistModels: [],
  isDefault: true,
  updatedAt: null,
};

const INCIDENT_SCAN_LIMIT = 500;

function readJsonArray(value: Prisma.JsonValue): Prisma.JsonValue[] {
  return Array.isArray(value) ? value : [];
}

function readDimensions(value: Prisma.JsonValue): FingerprintDimension[] {
  const unique = new Set<FingerprintDimension>();
  for (const item of readJsonArray(value)) {
    if (typeof item === "string" && isFingerprintDimension(item)) {
      unique.add(item);
    }
  }

  const dimensions = [...unique];
  return dimensions.length > 0 ? dimensions : [...DEFAULT_FINGERPRINT_DIMENSIONS];
}

function readAllowlist(value: Prisma.JsonValue): string[] {
  const seen = new Set<string>();
  const models: string[] = [];
  for (const item of readJsonArray(value)) {
    if (typeof item !== "string") {
      continue;
    }
    const trimmed = item.trim().slice(0, LOOP_LIMITS.allowlistModelLength.max);
    if (trimmed.length === 0) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    models.push(trimmed);
    if (models.length >= LOOP_LIMITS.allowlistModels) {
      break;
    }
  }
  return models;
}

function toConfigView(row: {
  enabled: boolean;
  windowSeconds: number;
  repeatThreshold: number;
  action: string;
  cooldownSeconds: number;
  fingerprintDimensionsJson: Prisma.JsonValue;
  allowlistModelsJson: Prisma.JsonValue;
  updatedAt: Date;
}): LoopConfigView {
  return {
    enabled: row.enabled,
    windowSeconds: row.windowSeconds,
    repeatThreshold: row.repeatThreshold,
    action: isLoopAction(row.action) ? row.action : LOOP_DEFAULTS.action,
    cooldownSeconds: row.cooldownSeconds,
    fingerprintDimensions: readDimensions(row.fingerprintDimensionsJson),
    allowlistModels: readAllowlist(row.allowlistModelsJson),
    isDefault: false,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Load the stored loop-protection config (or defaults) plus incidents derived
 * from `blocked_loop` audit events in the selected range. Callers must already
 * have authorized access to the project.
 */
export async function loadLoopSummary(
  projectId: string,
  range: UsageRange,
  now: Date = new Date(),
): Promise<LoopSummary> {
  const window = buildUsageWindow(range, now);

  const [row, blockedCount, rows] = await Promise.all([
    prisma.projectLoopProtection.findUnique({ where: { projectId } }),
    prisma.auditEvent.count({
      where: {
        projectId,
        outcome: "blocked_loop",
        createdAt: { gte: window.from, lte: window.to },
      },
    }),
    prisma.auditEvent.findMany({
      where: {
        projectId,
        outcome: "blocked_loop",
        createdAt: { gte: window.from, lte: window.to },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: INCIDENT_SCAN_LIMIT,
      select: {
        loopFingerprint: true,
        loopAction: true,
        loopRepeatCount: true,
        loopWindowSeconds: true,
        provider: true,
        model: true,
        apiKeyId: true,
        createdAt: true,
      },
    }),
  ]);

  const config = row ? toConfigView(row) : DEFAULT_CONFIG;
  const sources: LoopIncidentSource[] = rows.map((event) => ({
    loopFingerprint: event.loopFingerprint,
    loopAction: event.loopAction,
    loopRepeatCount: event.loopRepeatCount,
    loopWindowSeconds: event.loopWindowSeconds,
    provider: event.provider,
    model: event.model,
    apiKeyId: event.apiKeyId,
    createdAt: event.createdAt.toISOString(),
  }));

  return {
    ...config,
    range,
    blockedCount,
    incidents: groupLoopIncidents(sources, LOOP_LIMITS.incidents),
  };
}

export async function getProjectLoopForUser(
  userId: string,
  projectId: string,
  range: UsageRange,
  now: Date = new Date(),
): Promise<LoopSummary> {
  await requireProjectRole(userId, projectId, "viewer");
  return loadLoopSummary(projectId, range, now);
}

/** Members and above can change loop protection (matches the budget rule). */
export async function updateProjectLoopForUser(
  userId: string,
  projectId: string,
  input: UpdateLoopProtectionInput,
  range: UsageRange,
  now: Date = new Date(),
): Promise<LoopSummary> {
  await requireProjectRole(userId, projectId, "member");

  const dimensions = [...new Set(input.fingerprintDimensions)];
  const allowlistModels = [...new Set(input.allowlistModels.map((m) => m.trim()))].filter(
    (m) => m.length > 0,
  );
  const cooldownSeconds = input.cooldownSeconds ?? LOOP_DEFAULTS.cooldownSeconds;

  const data = {
    enabled: input.enabled,
    windowSeconds: input.windowSeconds,
    repeatThreshold: input.repeatThreshold,
    action: input.action,
    cooldownSeconds,
    fingerprintDimensionsJson: dimensions,
    allowlistModelsJson: allowlistModels,
    updatedBy: userId,
  } as const;

  await prisma.projectLoopProtection.upsert({
    where: { projectId },
    create: { projectId, ...data },
    update: data,
  });

  return loadLoopSummary(projectId, range, now);
}

import { Prisma } from "@prisma/client";

import {
  DEFAULT_BUDGET_LIMIT,
  DEFAULT_BUDGET_THRESHOLDS,
  MAX_BUDGET_THRESHOLDS,
  buildBudgetPeriod,
  forecastUsage,
  highestWarningLevel,
  summarizeBudgetUsage,
  type BudgetConfigView,
  type BudgetPeriod,
  type BudgetSummary,
} from "@/lib/budget";
import { prisma } from "@/lib/db";
import type { UpdateBudgetInput } from "@/lib/validators/budget";

import { requireProjectRole } from "./project-access";

const DEFAULT_CONFIG: BudgetConfigView = {
  enabled: false,
  period: "daily",
  metric: "requests",
  limitValue: DEFAULT_BUDGET_LIMIT,
  warningThresholds: [...DEFAULT_BUDGET_THRESHOLDS],
  isDefault: true,
  updatedAt: null,
};

function readThresholds(value: Prisma.JsonValue): number[] {
  const raw = Array.isArray(value) ? value : DEFAULT_BUDGET_THRESHOLDS;
  const unique = new Set<number>();

  for (const item of raw) {
    if (Number.isInteger(item) && typeof item === "number" && item >= 1 && item <= 99) {
      unique.add(item);
    }
  }

  return [...unique].sort((a, b) => a - b).slice(0, MAX_BUDGET_THRESHOLDS);
}

function toConfigView(row: {
  enabled: boolean;
  period: BudgetPeriod;
  metric: "requests";
  limitValue: number;
  warningThresholdsJson: Prisma.JsonValue;
  updatedAt: Date;
}): BudgetConfigView {
  return {
    enabled: row.enabled,
    period: row.period,
    metric: row.metric,
    limitValue: row.limitValue,
    warningThresholds: readThresholds(row.warningThresholdsJson),
    isDefault: false,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Load the stored budget (or defaults) plus derived usage for the current UTC
 * period. Callers must already have authorized access to the project.
 *
 * Usage is derived from append-only audit events, not the Redis counter, so the
 * dashboard needs no Redis connection. `blocked_budget` rows do not consume the
 * budget and are reported separately.
 */
export async function loadBudgetUsage(
  projectId: string,
  now: Date = new Date(),
): Promise<BudgetSummary> {
  const row = await prisma.projectBudget.findUnique({ where: { projectId } });
  const config = row ? toConfigView(row) : DEFAULT_CONFIG;
  const window = buildBudgetPeriod(config.period, now);

  const [used, blocked] = await Promise.all([
    prisma.auditEvent.count({
      where: {
        projectId,
        createdAt: { gte: window.start, lt: window.end },
        outcome: { notIn: ["blocked_budget", "blocked_loop"] },
      },
    }),
    prisma.auditEvent.count({
      where: {
        projectId,
        createdAt: { gte: window.start, lt: window.end },
        outcome: "blocked_budget",
      },
    }),
  ]);

  const math = summarizeBudgetUsage(used, config.limitValue);

  return {
    ...config,
    usage: {
      ...math,
      blocked,
      warningLevel: highestWarningLevel(math.percentUsed, config.warningThresholds),
      forecast: forecastUsage({
        used,
        periodStart: window.start,
        periodEnd: window.end,
        now,
      }),
      periodStart: window.start.toISOString(),
      periodEnd: window.end.toISOString(),
      resetAt: window.end.toISOString(),
      resetSeconds: window.resetSeconds,
    },
  };
}

export async function getProjectBudgetForUser(
  userId: string,
  projectId: string,
  now: Date = new Date(),
): Promise<BudgetSummary> {
  await requireProjectRole(userId, projectId, "viewer");
  return loadBudgetUsage(projectId, now);
}

/** Members and above can change the budget (matches the DLP policy rule). */
export async function updateProjectBudgetForUser(
  userId: string,
  projectId: string,
  input: UpdateBudgetInput,
  now: Date = new Date(),
): Promise<BudgetSummary> {
  await requireProjectRole(userId, projectId, "member");

  const thresholds = [...new Set(input.warningThresholds)].sort((a, b) => a - b);

  await prisma.projectBudget.upsert({
    where: { projectId },
    create: {
      projectId,
      enabled: input.enabled,
      period: input.period,
      metric: input.metric,
      limitValue: input.limitValue,
      warningThresholdsJson: thresholds,
      updatedBy: userId,
    },
    update: {
      enabled: input.enabled,
      period: input.period,
      metric: input.metric,
      limitValue: input.limitValue,
      warningThresholdsJson: thresholds,
      updatedBy: userId,
    },
  });

  return loadBudgetUsage(projectId, now);
}

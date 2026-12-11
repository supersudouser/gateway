/**
 * Pure request-budget helpers: UTC period windows, usage math, warning levels,
 * and a simple linear forecast. Shared by the dashboard, the budget page, and
 * the API. The gateway mirrors the period/TTL math in Python.
 */

export const BUDGET_PERIODS = ["hourly", "daily", "monthly"] as const;
export type BudgetPeriod = (typeof BUDGET_PERIODS)[number];

export const BUDGET_PERIOD_LABELS: Record<BudgetPeriod, string> = {
  hourly: "Hourly",
  daily: "Daily",
  monthly: "Monthly",
};

export const BUDGET_PERIOD_RESETS: Record<BudgetPeriod, string> = {
  hourly: "Resets at the top of the next UTC hour.",
  daily: "Resets at 00:00 UTC.",
  monthly: "Resets on the 1st of the month at 00:00 UTC.",
};

export const BUDGET_METRIC_LABELS = { requests: "Requests" } as const;

export const DEFAULT_BUDGET_LIMIT = 1000;
export const DEFAULT_BUDGET_THRESHOLDS = [50, 80, 90] as const;
export const MAX_BUDGET_THRESHOLDS = 4;
export const MAX_BUDGET_LIMIT = 10_000_000;

export type BudgetConfigView = {
  enabled: boolean;
  period: BudgetPeriod;
  metric: "requests";
  limitValue: number;
  warningThresholds: number[];
  isDefault: boolean;
  updatedAt: string | null;
};

export type BudgetUsageView = {
  used: number;
  blocked: number;
  remaining: number;
  percentUsed: number;
  exceeded: boolean;
  warningLevel: number | null;
  forecast: number | null;
  periodStart: string;
  periodEnd: string;
  resetAt: string;
  resetSeconds: number;
};

export type BudgetSummary = BudgetConfigView & { usage: BudgetUsageView };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function isBudgetPeriod(value: string): value is BudgetPeriod {
  return (BUDGET_PERIODS as readonly string[]).includes(value);
}

export type BudgetPeriodWindow = {
  start: Date;
  end: Date;
  /** Whole seconds until the period ends (never negative). */
  resetSeconds: number;
};

/**
 * Compute the current UTC period window. Buckets follow the same boundaries as
 * the gateway's Redis keys: hour, UTC day, UTC calendar month.
 */
export function buildBudgetPeriod(
  period: BudgetPeriod,
  now: Date = new Date(),
): BudgetPeriodWindow {
  const start = new Date(now.getTime());
  start.setUTCMilliseconds(0);
  start.setUTCSeconds(0);
  start.setUTCMinutes(0);

  let end: Date;
  if (period === "hourly") {
    end = new Date(start.getTime() + HOUR_MS);
  } else if (period === "daily") {
    start.setUTCHours(0, 0, 0, 0);
    end = new Date(start.getTime() + DAY_MS);
  } else {
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(1);
    end = new Date(start.getTime());
    end.setUTCMonth(end.getUTCMonth() + 1);
  }

  return {
    start,
    end,
    resetSeconds: Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 1000)),
  };
}

/**
 * Calendar bucket key used by the gateway, e.g. `2026121013` (hourly),
 * `20261210` (daily), `202612` (monthly). UTC only.
 */
export function budgetBucket(period: BudgetPeriod, now: Date = new Date()): string {
  const iso = now.toISOString();
  if (period === "hourly") {
    return iso.slice(0, 10).replace(/-/g, "") + iso.slice(11, 13);
  }
  if (period === "daily") {
    return iso.slice(0, 10).replace(/-/g, "");
  }
  return iso.slice(0, 7).replace(/-/g, "");
}

export type BudgetUsageMath = {
  used: number;
  remaining: number;
  percentUsed: number;
  exceeded: boolean;
};

/** Clamp usage math so a missing/odd limit can never divide by zero. */
export function summarizeBudgetUsage(used: number, limitValue: number): BudgetUsageMath {
  const safeUsed = Math.max(0, Math.trunc(used));
  const limit = Math.max(1, Math.trunc(limitValue));

  return {
    used: safeUsed,
    remaining: Math.max(0, limit - safeUsed),
    percentUsed: Math.round((safeUsed / limit) * 1000) / 10,
    exceeded: safeUsed >= limit,
  };
}

/**
 * Highest crossed warning threshold (or 100 once exhausted). Returns `null`
 * when usage is below every configured threshold.
 */
export function highestWarningLevel(
  percentUsed: number,
  thresholds: readonly number[],
): number | null {
  const levels = [...new Set([...thresholds, 100])]
    .filter((level) => Number.isInteger(level) && level >= 1 && level <= 100)
    .sort((a, b) => a - b);

  let crossed: number | null = null;
  for (const level of levels) {
    if (percentUsed >= level) {
      crossed = level;
    }
  }
  return crossed;
}

export type BudgetForecastInput = {
  used: number;
  periodStart: Date;
  periodEnd: Date;
  now: Date;
};

/**
 * Linear projection of usage over the current period. Returns `null` until a
 * meaningful slice of the period has elapsed, so early estimates are not
 * misleading. Exhausted or finished periods return the observed usage.
 */
export function forecastUsage(input: BudgetForecastInput): number | null {
  const { used, periodStart, periodEnd, now } = input;
  const total = periodEnd.getTime() - periodStart.getTime();
  if (total <= 0) {
    return null;
  }

  const elapsed = now.getTime() - periodStart.getTime();
  if (elapsed <= 0) {
    return null;
  }
  if (elapsed >= total) {
    return used;
  }

  const fraction = elapsed / total;
  if (fraction < 0.01) {
    return null;
  }

  return Math.round(used / fraction);
}

/** Human label for a period window, e.g. `Dec 10 · UTC`. */
export function formatBudgetPeriodLabel(
  start: Date,
  end: Date,
  period: BudgetPeriod,
): string {
  if (period === "hourly") {
    return `${start.toISOString().slice(11, 16)}–${end
      .toISOString()
      .slice(11, 16)} UTC`;
  }
  if (period === "daily") {
    return `${start.toISOString().slice(0, 10)} (UTC day)`;
  }
  return `${start.toISOString().slice(0, 7)} (UTC month)`;
}

export function formatResetAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return `${date.toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

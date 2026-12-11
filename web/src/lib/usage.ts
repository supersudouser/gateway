import type { AuditEventView } from "@/lib/audit";
import { AUDIT_OUTCOMES, type AuditOutcome } from "@/lib/audit-outcomes";
import type { BudgetSummary } from "@/lib/budget";
import { usageRangeSchema } from "@/lib/validators/usage";

export const USAGE_RANGES = ["24h", "7d", "30d"] as const;
export type UsageRange = (typeof USAGE_RANGES)[number];

export const DEFAULT_USAGE_RANGE: UsageRange = "7d";

export const USAGE_RANGE_LABELS: Record<UsageRange, string> = {
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
};

export const USAGE_RANGE_SHORT: Record<UsageRange, string> = {
  "24h": "24h",
  "7d": "7d",
  "30d": "30d",
};

const RANGE_MS: Record<UsageRange, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * PostgreSQL `to_char` patterns for bucket labels. The literal `.000Z` suffix
 * is required so labels match `Date.prototype.toISOString()` exactly; series
 * rows are folded into the zero-filled bucket list by string key.
 */
export const USAGE_BUCKET_SQL_FORMAT: Record<UsageBucketSize, string> = {
  hour: 'YYYY-MM-DD"T"HH24:00:00.000"Z"',
  day: 'YYYY-MM-DD"T"00:00:00.000"Z"',
};

export type UsageBucketSize = "hour" | "day";

export type UsageWindow = {
  range: UsageRange;
  from: Date;
  to: Date;
  bucket: UsageBucketSize;
};

export type UsageOutcomeCounts = Record<AuditOutcome, number>;

export type UsageOutcomeTotals = {
  requests: number;
  allowed: number;
  redacted: number;
  blockedPii: number;
  blockedPromptInjection: number;
  blockedDlpUnavailable: number;
  blockedBudget: number;
  blockedLoop: number;
  errors: number;
  blockedTotal: number;
  /** Blocked requests as a percentage of all requests, one decimal. */
  blockRatePct: number;
};

export type UsageTotals = UsageOutcomeTotals & {
  violations: number;
  avgLatencyMs: number | null;
  avgDlpLatencyMs: number | null;
  avgUpstreamLatencyMs: number | null;
};

export type UsagePoint = {
  bucket: string;
  total: number;
  allowed: number;
  redacted: number;
  blocked: number;
  error: number;
};

export type UsageBreakdownRow = {
  label: string;
  count: number;
};

export type UsageSetup = {
  activeKeys: number;
  activeProviders: number;
  hasPolicy: boolean;
};

export type UsageSummary = {
  range: UsageRange;
  window: { from: string; to: string; bucket: UsageBucketSize };
  totals: UsageTotals;
  series: UsagePoint[];
  entities: UsageBreakdownRow[];
  providers: UsageBreakdownRow[];
  models: UsageBreakdownRow[];
  recentEvents: AuditEventView[];
  setup: UsageSetup;
  budget: BudgetSummary;
};

/** Raw outcome bucket row, as returned by the database aggregation. */
export type RawUsageBucket = {
  bucket: string;
  outcome: AuditOutcome;
  count: number;
};

export function isUsageRange(value: string): value is UsageRange {
  return (USAGE_RANGES as readonly string[]).includes(value);
}

export function parseUsageRange(raw: string | null | undefined): {
  range: UsageRange;
  error: string | null;
} {
  if (!raw) {
    return { range: DEFAULT_USAGE_RANGE, error: null };
  }

  const parsed = usageRangeSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      range: DEFAULT_USAGE_RANGE,
      error: "Range must be one of 24h, 7d, or 30d.",
    };
  }

  return { range: parsed.data, error: null };
}

export function buildUsageWindow(
  range: UsageRange,
  now: Date = new Date(),
): UsageWindow {
  return {
    range,
    from: new Date(now.getTime() - RANGE_MS[range]),
    to: now,
    bucket: range === "24h" ? "hour" : "day",
  };
}

function floorToBucket(date: Date, bucket: UsageBucketSize): Date {
  const floored = new Date(date.getTime());
  floored.setUTCMinutes(0, 0, 0);
  if (bucket === "day") {
    floored.setUTCHours(0, 0, 0, 0);
  }
  return floored;
}

/** Canonical (Zulu) ISO timestamp for the start of a bucket. */
export function bucketKey(date: Date, bucket: UsageBucketSize): string {
  return floorToBucket(date, bucket).toISOString();
}

/**
 * Bucket starts covering the window, inclusive of both ends. The window is
 * bounded by the range selector, so this is at most 25 hourly or 31 daily
 * buckets.
 */
export function buildBucketStarts(window: UsageWindow): string[] {
  const step = window.bucket === "hour" ? HOUR_MS : DAY_MS;
  const start = floorToBucket(window.from, window.bucket).getTime();
  const end = floorToBucket(window.to, window.bucket).getTime();
  const starts: string[] = [];

  for (let time = start; time <= end; time += step) {
    starts.push(new Date(time).toISOString());
  }

  return starts;
}

export function emptyOutcomeCounts(): UsageOutcomeCounts {
  return AUDIT_OUTCOMES.reduce<UsageOutcomeCounts>((counts, outcome) => {
    counts[outcome] = 0;
    return counts;
  }, {} as UsageOutcomeCounts);
}

function percent(part: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  // One decimal place, e.g. 12.5%.
  return Math.round((part / total) * 1000) / 10;
}

export function summarizeOutcomeCounts(
  counts: UsageOutcomeCounts,
): UsageOutcomeTotals {
  const requests = AUDIT_OUTCOMES.reduce(
    (total, outcome) => total + counts[outcome],
    0,
  );
  const blockedTotal =
    counts.blocked_pii +
    counts.blocked_prompt_injection +
    counts.blocked_dlp_unavailable +
    counts.blocked_budget +
    counts.blocked_loop;

  return {
    requests,
    allowed: counts.allowed,
    redacted: counts.redacted,
    blockedPii: counts.blocked_pii,
    blockedPromptInjection: counts.blocked_prompt_injection,
    blockedDlpUnavailable: counts.blocked_dlp_unavailable,
    blockedBudget: counts.blocked_budget,
    blockedLoop: counts.blocked_loop,
    errors: counts.error,
    blockedTotal,
    blockRatePct: percent(blockedTotal, requests),
  };
}

/** Zero-fill every bucket in the window and fold outcomes into chart series. */
export function buildUsageSeries(
  window: UsageWindow,
  rows: RawUsageBucket[],
): UsagePoint[] {
  const starts = buildBucketStarts(window);
  const index = new Map(starts.map((key, position) => [key, position]));
  const points: UsagePoint[] = starts.map((bucket) => ({
    bucket,
    total: 0,
    allowed: 0,
    redacted: 0,
    blocked: 0,
    error: 0,
  }));

  for (const row of rows) {
    const position = index.get(row.bucket);
    if (position === undefined) {
      continue;
    }

    const point = points[position];
    if (!point) {
      continue;
    }

    point.total += row.count;
    switch (row.outcome) {
      case "allowed":
        point.allowed += row.count;
        break;
      case "redacted":
        point.redacted += row.count;
        break;
      case "blocked_pii":
      case "blocked_prompt_injection":
      case "blocked_dlp_unavailable":
      case "blocked_budget":
      case "blocked_loop":
        point.blocked += row.count;
        break;
      case "error":
        point.error += row.count;
        break;
    }
  }

  return points;
}

export function formatBucketLabel(
  bucket: string,
  bucketSize: UsageBucketSize,
): string {
  const date = new Date(bucket);
  if (Number.isNaN(date.getTime())) {
    return bucket;
  }

  if (bucketSize === "hour") {
    return `${String(date.getUTCHours()).padStart(2, "0")}:00`;
  }

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function formatBucketRange(bucket: string, bucketSize: UsageBucketSize): string {
  const date = new Date(bucket);
  if (Number.isNaN(date.getTime())) {
    return bucket;
  }

  if (bucketSize === "day") {
    return `${date.toISOString().slice(0, 10)} (UTC day)`;
  }

  const start = new Date(date.getTime());
  const end = new Date(date.getTime() + HOUR_MS);

  return `${start.toISOString().replace("T", " ").slice(0, 16)}–${end
    .toISOString()
    .replace("T", " ")
    .slice(11, 16)} UTC`;
}

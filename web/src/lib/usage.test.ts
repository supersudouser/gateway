import { describe, expect, it } from "vitest";

import {
  bucketKey,
  buildBucketStarts,
  buildUsageSeries,
  buildUsageWindow,
  emptyOutcomeCounts,
  formatBucketLabel,
  formatBucketRange,
  parseUsageRange,
  summarizeOutcomeCounts,
  USAGE_BUCKET_SQL_FORMAT,
} from "./usage";

const NOW = new Date("2026-12-10T13:37:45.000Z");

describe("usage range parsing", () => {
  it("defaults to 7 days when the parameter is absent", () => {
    expect(parseUsageRange(null)).toEqual({ range: "7d", error: null });
    expect(parseUsageRange(undefined)).toEqual({ range: "7d", error: null });
    expect(parseUsageRange("")).toEqual({ range: "7d", error: null });
  });

  it("accepts supported ranges", () => {
    for (const range of ["24h", "7d", "30d"] as const) {
      expect(parseUsageRange(range)).toEqual({ range, error: null });
    }
  });

  it("rejects anything else and falls back to the default", () => {
    const result = parseUsageRange("90d");
    expect(result.range).toBe("7d");
    expect(result.error).toBe("Range must be one of 24h, 7d, or 30d.");
  });
});

describe("usage windows and buckets", () => {
  it("computes a 24h window with hourly buckets", () => {
    const window = buildUsageWindow("24h", NOW);

    expect(window.from.toISOString()).toBe("2026-12-09T13:37:45.000Z");
    expect(window.to.toISOString()).toBe("2026-12-10T13:37:45.000Z");
    expect(window.bucket).toBe("hour");
  });

  it("computes 7d and 30d windows with daily buckets", () => {
    const week = buildUsageWindow("7d", NOW);
    expect(week.bucket).toBe("day");
    expect(week.from.toISOString()).toBe("2026-12-03T13:37:45.000Z");

    const month = buildUsageWindow("30d", NOW);
    expect(month.bucket).toBe("day");
    expect(month.from.toISOString()).toBe("2026-11-10T13:37:45.000Z");
  });

  it("floors bucket keys to UTC hour or day", () => {
    expect(bucketKey(NOW, "hour")).toBe("2026-12-10T13:00:00.000Z");
    expect(bucketKey(NOW, "day")).toBe("2026-12-10T00:00:00.000Z");
  });

  it("zero-fills inclusive bucket starts for each range", () => {
    const day = buildBucketStarts(buildUsageWindow("24h", NOW));
    expect(day).toHaveLength(25);
    expect(day[0]).toBe("2026-12-09T13:00:00.000Z");
    expect(day.at(-1)).toBe("2026-12-10T13:00:00.000Z");

    const week = buildBucketStarts(buildUsageWindow("7d", NOW));
    expect(week).toHaveLength(8);
    expect(week[0]).toBe("2026-12-03T00:00:00.000Z");

    const month = buildBucketStarts(buildUsageWindow("30d", NOW));
    expect(month).toHaveLength(31);
    expect(month[0]).toBe("2026-11-10T00:00:00.000Z");
    expect(month.at(-1)).toBe("2026-12-10T00:00:00.000Z");
  });
});

describe("usage totals", () => {
  it("sums outcomes and computes the block rate", () => {
    const counts = emptyOutcomeCounts();
    counts.allowed = 6;
    counts.redacted = 2;
    counts.blocked_pii = 1;
    counts.blocked_prompt_injection = 1;
    counts.blocked_dlp_unavailable = 1;
    counts.error = 1;

    const totals = summarizeOutcomeCounts(counts);

    expect(totals.requests).toBe(12);
    expect(totals.blockedTotal).toBe(3);
    expect(totals.blockRatePct).toBe(25);
    expect(totals.errors).toBe(1);
  });

  it("rounds the block rate to one decimal place", () => {
    const counts = emptyOutcomeCounts();
    counts.allowed = 2;
    counts.blocked_pii = 1;

    expect(summarizeOutcomeCounts(counts).blockRatePct).toBe(33.3);
  });

  it("counts budget blocks in the blocked total", () => {
    const counts = emptyOutcomeCounts();
    counts.allowed = 1;
    counts.blocked_budget = 3;

    const totals = summarizeOutcomeCounts(counts);

    expect(totals.requests).toBe(4);
    expect(totals.blockedBudget).toBe(3);
    expect(totals.blockedTotal).toBe(3);
    expect(totals.blockRatePct).toBe(75);
  });

  it("counts loop blocks in the blocked total", () => {
    const counts = emptyOutcomeCounts();
    counts.allowed = 1;
    counts.blocked_loop = 3;

    const totals = summarizeOutcomeCounts(counts);

    expect(totals.requests).toBe(4);
    expect(totals.blockedLoop).toBe(3);
    expect(totals.blockedTotal).toBe(3);
    expect(totals.blockRatePct).toBe(75);
  });

  it("handles an empty window without dividing by zero", () => {    const totals = summarizeOutcomeCounts(emptyOutcomeCounts());
    expect(totals.requests).toBe(0);
    expect(totals.blockedTotal).toBe(0);
    expect(totals.blockRatePct).toBe(0);
  });
});

describe("usage series", () => {
  it("folds outcomes into stacked buckets and ignores out-of-window rows", () => {
    const window = buildUsageWindow("24h", NOW);
    const series = buildUsageSeries(window, [
      { bucket: "2026-12-10T13:00:00.000Z", outcome: "allowed", count: 2 },
      { bucket: "2026-12-10T13:00:00.000Z", outcome: "redacted", count: 1 },
      { bucket: "2026-12-10T13:00:00.000Z", outcome: "blocked_pii", count: 3 },
      { bucket: "2026-12-10T12:00:00.000Z", outcome: "error", count: 1 },
      { bucket: "2026-12-10T12:00:00.000Z", outcome: "blocked_prompt_injection", count: 2 },
      { bucket: "2026-12-11T00:00:00.000Z", outcome: "allowed", count: 99 },
    ]);

    expect(series).toHaveLength(25);

    const current = series.find((point) => point.bucket === "2026-12-10T13:00:00.000Z");
    expect(current).toMatchObject({
      total: 6,
      allowed: 2,
      redacted: 1,
      blocked: 3,
      error: 0,
    });

    const previous = series.find((point) => point.bucket === "2026-12-10T12:00:00.000Z");
    expect(previous).toMatchObject({ total: 3, blocked: 2, error: 1 });

    const first = series[0];
    expect(first).toMatchObject({ total: 0, allowed: 0, redacted: 0, blocked: 0, error: 0 });
  });

  it("folds budget blocks into the blocked series", () => {
    const window = buildUsageWindow("24h", NOW);
    const series = buildUsageSeries(window, [
      { bucket: "2026-12-10T13:00:00.000Z", outcome: "blocked_budget", count: 4 },
    ]);

    expect(series.find((point) => point.bucket === "2026-12-10T13:00:00.000Z")).toMatchObject(
      { total: 4, allowed: 0, redacted: 0, blocked: 4, error: 0 },
    );
  });

  it("folds loop blocks into the blocked series", () => {
    const window = buildUsageWindow("24h", NOW);
    const series = buildUsageSeries(window, [
      { bucket: "2026-12-10T13:00:00.000Z", outcome: "blocked_loop", count: 2 },
    ]);

    expect(series.find((point) => point.bucket === "2026-12-10T13:00:00.000Z")).toMatchObject(
      { total: 2, allowed: 0, redacted: 0, blocked: 2, error: 0 },
    );
  });

  it("keeps the series total in sync with the summed points", () => {
    const window = buildUsageWindow("7d", NOW);
    const series = buildUsageSeries(window, [
      { bucket: "2026-12-04T00:00:00.000Z", outcome: "allowed", count: 4 },
      { bucket: "2026-12-09T00:00:00.000Z", outcome: "blocked_dlp_unavailable", count: 1 },
    ]);

    expect(series.reduce((total, point) => total + point.total, 0)).toBe(5);
    expect(series.reduce((total, point) => total + point.blocked, 0)).toBe(1);
  });
});

describe("bucket labels", () => {
  it("keeps SQL bucket labels aligned with ISO series keys", () => {
    expect(USAGE_BUCKET_SQL_FORMAT.hour).toContain('.000"Z"');
    expect(USAGE_BUCKET_SQL_FORMAT.day).toContain('.000"Z"');
  });

  it("formats hourly and daily labels in UTC", () => {
    expect(formatBucketLabel("2026-12-10T13:00:00.000Z", "hour")).toBe("13:00");
    expect(formatBucketLabel("2026-12-10T00:00:00.000Z", "day")).toBe("Dec 10");
  });

  it("formats accessible bucket ranges", () => {
    expect(formatBucketRange("2026-12-10T13:00:00.000Z", "hour")).toBe(
      "2026-12-10 13:00–14:00 UTC",
    );
    expect(formatBucketRange("2026-12-10T00:00:00.000Z", "day")).toBe(
      "2026-12-10 (UTC day)",
    );
  });
});

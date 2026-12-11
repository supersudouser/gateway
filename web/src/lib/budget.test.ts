import { describe, expect, it } from "vitest";

import {
  buildBudgetPeriod,
  budgetBucket,
  forecastUsage,
  highestWarningLevel,
  summarizeBudgetUsage,
} from "./budget";
import { updateBudgetSchema } from "./validators/budget";

const NOW = new Date("2026-12-10T13:37:45.000Z");

describe("budget periods", () => {
  it("computes the UTC hourly window and reset seconds", () => {
    const window = buildBudgetPeriod("hourly", NOW);

    expect(window.start.toISOString()).toBe("2026-12-10T13:00:00.000Z");
    expect(window.end.toISOString()).toBe("2026-12-10T14:00:00.000Z");
    expect(window.resetSeconds).toBe(1335);
  });

  it("computes the UTC day window", () => {
    const window = buildBudgetPeriod("daily", NOW);

    expect(window.start.toISOString()).toBe("2026-12-10T00:00:00.000Z");
    expect(window.end.toISOString()).toBe("2026-12-11T00:00:00.000Z");
    expect(window.resetSeconds).toBe(37_335);
  });

  it("computes the UTC month window across a year boundary", () => {
    const window = buildBudgetPeriod("monthly", NOW);

    expect(window.start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(window.end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(window.resetSeconds).toBe(1_851_735);
  });

  it("matches the gateway bucket keys", () => {
    expect(budgetBucket("hourly", NOW)).toBe("2026121013");
    expect(budgetBucket("daily", NOW)).toBe("20261210");
    expect(budgetBucket("monthly", NOW)).toBe("202612");
  });
});

describe("budget usage math", () => {
  it("computes remaining and percentage", () => {
    expect(summarizeBudgetUsage(0, 100)).toEqual({
      used: 0,
      remaining: 100,
      percentUsed: 0,
      exceeded: false,
    });
    expect(summarizeBudgetUsage(25, 200)).toMatchObject({
      remaining: 175,
      percentUsed: 12.5,
      exceeded: false,
    });
  });

  it("flags exhaustion and never returns a negative remainder", () => {
    expect(summarizeBudgetUsage(100, 100)).toMatchObject({
      remaining: 0,
      percentUsed: 100,
      exceeded: true,
    });
    expect(summarizeBudgetUsage(250, 100)).toMatchObject({
      remaining: 0,
      percentUsed: 250,
      exceeded: true,
    });
  });

  it("clamps negative input and a zero limit", () => {
    expect(summarizeBudgetUsage(-5, 0)).toMatchObject({
      used: 0,
      remaining: 1,
      percentUsed: 0,
      exceeded: false,
    });
  });
});

describe("warning thresholds", () => {
  const thresholds = [50, 80, 90];

  it("returns the highest crossed level", () => {
    expect(highestWarningLevel(12, thresholds)).toBeNull();
    expect(highestWarningLevel(49.9, thresholds)).toBeNull();
    expect(highestWarningLevel(50, thresholds)).toBe(50);
    expect(highestWarningLevel(85, thresholds)).toBe(80);
    expect(highestWarningLevel(95, thresholds)).toBe(90);
  });

  it("reports 100 once exhausted and ignores invalid levels", () => {
    expect(highestWarningLevel(100, thresholds)).toBe(100);
    expect(highestWarningLevel(400, [0, 150, 100, NaN])).toBe(100);
  });
});

describe("budget forecast", () => {
  const periodStart = new Date("2026-12-10T00:00:00.000Z");
  const periodEnd = new Date("2026-12-11T00:00:00.000Z");

  it("extrapolates linearly from elapsed usage", () => {
    expect(
      forecastUsage({
        used: 10,
        periodStart,
        periodEnd,
        now: new Date("2026-12-10T12:00:00.000Z"),
      }),
    ).toBe(20);
  });

  it("returns zero for no usage and the observed total after the period", () => {
    expect(
      forecastUsage({
        used: 0,
        periodStart,
        periodEnd,
        now: new Date("2026-12-10T12:00:00.000Z"),
      }),
    ).toBe(0);
    expect(
      forecastUsage({
        used: 42,
        periodStart,
        periodEnd,
        now: new Date("2026-12-11T06:00:00.000Z"),
      }),
    ).toBe(42);
  });

  it("waits for a meaningful slice of the period before projecting", () => {
    expect(
      forecastUsage({
        used: 1,
        periodStart,
        periodEnd,
        now: periodStart,
      }),
    ).toBeNull();
    expect(
      forecastUsage({
        used: 1,
        periodStart,
        periodEnd,
        now: new Date("2026-12-10T00:05:00.000Z"),
      }),
    ).toBeNull();
  });
});

describe("budget payload validation", () => {
  const valid = {
    enabled: true,
    period: "hourly",
    metric: "requests",
    limitValue: 3,
    warningThresholds: [50, 80, 90],
  };

  it("accepts a valid payload and defaults the metric", () => {
    const parsed = updateBudgetSchema.parse({
      enabled: false,
      period: "daily",
      limitValue: 1000,
    });

    expect(parsed.metric).toBe("requests");
    expect(parsed.warningThresholds).toEqual([50, 80, 90]);
    expect(updateBudgetSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects out-of-range and non-integer limits", () => {
    expect(
      updateBudgetSchema.safeParse({ ...valid, limitValue: 0 }).success,
    ).toBe(false);
    expect(
      updateBudgetSchema.safeParse({ ...valid, limitValue: 10_000_001 }).success,
    ).toBe(false);
    expect(
      updateBudgetSchema.safeParse({ ...valid, limitValue: 1.5 }).success,
    ).toBe(false);
  });

  it("rejects duplicate, too many, and out-of-range thresholds", () => {
    expect(
      updateBudgetSchema.safeParse({ ...valid, warningThresholds: [50, 50] }).success,
    ).toBe(false);
    expect(
      updateBudgetSchema.safeParse({ ...valid, warningThresholds: [10, 20, 30, 40, 50] })
        .success,
    ).toBe(false);
    expect(
      updateBudgetSchema.safeParse({ ...valid, warningThresholds: [0] }).success,
    ).toBe(false);
    expect(
      updateBudgetSchema.safeParse({ ...valid, warningThresholds: [100] }).success,
    ).toBe(false);
  });

  it("rejects unknown fields and unsupported metrics", () => {
    expect(
      updateBudgetSchema.safeParse({ ...valid, tokenLimit: 500 }).success,
    ).toBe(false);
    expect(
      updateBudgetSchema.safeParse({ ...valid, metric: "tokens" }).success,
    ).toBe(false);
    expect(
      updateBudgetSchema.safeParse({ ...valid, period: "weekly" }).success,
    ).toBe(false);
  });
});

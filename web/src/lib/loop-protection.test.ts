import { describe, expect, it } from "vitest";

import {
  formatCooldownUntil,
  formatDuration,
  groupLoopIncidents,
  shortFingerprint,
  type LoopIncidentSource,
} from "./loop-protection";
import { updateLoopProtectionSchema } from "./validators/loop-protection";

function source(overrides: Partial<LoopIncidentSource>): LoopIncidentSource {
  return {
    loopFingerprint: "abcdef0123456789",
    loopAction: "block",
    loopRepeatCount: 3,
    loopWindowSeconds: 60,
    provider: "openai",
    model: "gpt-4.1-mini",
    apiKeyId: "key_1",
    createdAt: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

describe("loop formatting", () => {
  it("formats durations compactly", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(60)).toBe("1m");
    expect(formatDuration(90)).toBe("1m 30s");
    expect(formatDuration(3600)).toBe("1h");
    expect(formatDuration(5400)).toBe("1h 30m");
    expect(formatDuration(86_400)).toBe("1d");
  });

  it("formats cooldown deadlines in UTC", () => {
    expect(formatCooldownUntil("2026-12-10T13:47:00.000Z")).toBe(
      "2026-12-10 13:47 UTC",
    );
    expect(formatCooldownUntil(null)).toBe("—");
    expect(formatCooldownUntil("nope")).toBe("nope");
  });

  it("keeps short fingerprints intact and truncates long ones", () => {
    expect(shortFingerprint("abcdef0123456789")).toBe("abcdef0123456789");
    expect(shortFingerprint("abcdef0123456789ff")).toBe("abcdef0123456789…");
  });
});

describe("loop incident grouping", () => {
  it("groups by fingerprint and keeps the highest repeat count", () => {
    const incidents = groupLoopIncidents([
      source({ createdAt: "2026-12-10T10:00:00.000Z", loopRepeatCount: 3 }),
      source({ createdAt: "2026-12-10T10:05:00.000Z", loopRepeatCount: 7 }),
      source({
        loopFingerprint: "ffff000000000000",
        createdAt: "2026-12-10T09:00:00.000Z",
        provider: "groq",
      }),
    ]);

    expect(incidents).toHaveLength(2);
    expect(incidents[0]?.fingerprint).toBe("abcdef0123456789");
    expect(incidents[0]?.repeats).toBe(7);
    expect(incidents[0]?.firstSeen).toBe("2026-12-10T10:00:00.000Z");
    expect(incidents[0]?.lastSeen).toBe("2026-12-10T10:05:00.000Z");
    expect(incidents[1]?.provider).toBe("groq");
  });

  it("uses the newest row for provider/model and action", () => {
    const incidents = groupLoopIncidents([
      source({ createdAt: "2026-12-10T10:00:00.000Z" }),
      source({
        createdAt: "2026-12-10T10:05:00.000Z",
        loopAction: "cooldown",
        provider: "groq",
        model: "llama-3.3-70b-versatile",
      }),
    ]);

    expect(incidents[0]?.action).toBe("cooldown");
    expect(incidents[0]?.provider).toBe("groq");
    expect(incidents[0]?.model).toBe("llama-3.3-70b-versatile");
  });

  it("skips rows without a fingerprint and respects the limit", () => {
    const rows = [
      source({ loopFingerprint: null }),
      source({ loopFingerprint: "aaaaaaaaaaaaaaaa", createdAt: "2026-12-10T11:00:00.000Z" }),
      source({ loopFingerprint: "bbbbbbbbbbbbbbbb", createdAt: "2026-12-10T12:00:00.000Z" }),
    ];
    const incidents = groupLoopIncidents(rows);

    expect(incidents.map((incident) => incident.fingerprint)).toEqual([
      "bbbbbbbbbbbbbbbb",
      "aaaaaaaaaaaaaaaa",
    ]);
    expect(groupLoopIncidents(rows, 1)).toHaveLength(1);
  });

  it("defaults unknown actions to block", () => {
    const incidents = groupLoopIncidents([source({ loopAction: "explode" })]);
    expect(incidents[0]?.action).toBe("block");
  });
});

describe("loop payload validation", () => {
  const valid = {
    enabled: true,
    windowSeconds: 60,
    repeatThreshold: 3,
    action: "block",
    fingerprintDimensions: ["api_key", "provider", "model", "prompt"],
    allowlistModels: ["llama-3.3-70b-versatile"],
  };

  it("accepts a valid payload", () => {
    expect(updateLoopProtectionSchema.safeParse(valid).success).toBe(true);
  });

  it("requires cooldown seconds for the cooldown action", () => {
    expect(
      updateLoopProtectionSchema.safeParse({ ...valid, action: "cooldown" }).success,
    ).toBe(false);
    expect(
      updateLoopProtectionSchema.safeParse({
        ...valid,
        action: "cooldown",
        cooldownSeconds: 300,
      }).success,
    ).toBe(true);
  });

  it("rejects out-of-range window, threshold, and cooldown values", () => {
    expect(updateLoopProtectionSchema.safeParse({ ...valid, windowSeconds: 5 }).success).toBe(
      false,
    );
    expect(
      updateLoopProtectionSchema.safeParse({ ...valid, windowSeconds: 4000 }).success,
    ).toBe(false);
    expect(
      updateLoopProtectionSchema.safeParse({ ...valid, repeatThreshold: 1 }).success,
    ).toBe(false);
    expect(
      updateLoopProtectionSchema.safeParse({
        ...valid,
        action: "cooldown",
        cooldownSeconds: 10,
      }).success,
    ).toBe(false);
  });

  it("requires at least one unique dimension from the allowed set", () => {
    expect(
      updateLoopProtectionSchema.safeParse({ ...valid, fingerprintDimensions: [] }).success,
    ).toBe(false);
    expect(
      updateLoopProtectionSchema.safeParse({
        ...valid,
        fingerprintDimensions: ["provider", "provider"],
      }).success,
    ).toBe(false);
    expect(
      updateLoopProtectionSchema.safeParse({
        ...valid,
        fingerprintDimensions: ["provider", "username"],
      }).success,
    ).toBe(false);
  });

  it("rejects duplicate allowlist models and unknown fields", () => {
    expect(
      updateLoopProtectionSchema.safeParse({
        ...valid,
        allowlistModels: ["gpt-4.1-mini", "GPT-4.1-MINI"],
      }).success,
    ).toBe(false);
    expect(
      updateLoopProtectionSchema.safeParse({ ...valid, bypassHeader: "x-allow" }).success,
    ).toBe(false);
  });

  it("limits the allowlist size and model name length", () => {
    expect(
      updateLoopProtectionSchema.safeParse({
        ...valid,
        allowlistModels: Array.from({ length: 51 }, (_, index) => `model-${index}`),
      }).success,
    ).toBe(false);
    expect(
      updateLoopProtectionSchema.safeParse({
        ...valid,
        allowlistModels: ["m".repeat(121)],
      }).success,
    ).toBe(false);
  });
});

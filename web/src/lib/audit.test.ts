import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  buildAuditCsv,
  buildAuditFilename,
  buildAuditWhere,
  csvCell,
  isAuditIngestConfigured,
  serializeAuditEvent,
  verifyAuditIngestSecret,
  type AuditEventRecord,
  type AuditEventView,
} from "./audit";
import { parseAuditFilters, auditFilterParams } from "./audit-query";
import { auditIngestSchema } from "./validators/audit";

function params(record: Record<string, string>): URLSearchParams {
  return new URLSearchParams(record);
}

describe("audit filter parsing", () => {
  it("parses valid filters and clamps paging", () => {
    const { filters, error } = parseAuditFilters(
      params({
        from: "2026-12-01",
        to: "2026-12-02",
        outcome: "blocked_prompt_injection",
        provider: "openai",
        model: "gpt-4.1-mini",
        requestId: "req_abc",
        entityType: "PROMPT_INJECTION",
        statusCode: "400",
        page: "2",
        limit: "999",
      }),
    );

    expect(error).toBeNull();
    expect(filters).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-02",
      outcome: "blocked_prompt_injection",
      provider: "openai",
      model: "gpt-4.1-mini",
      requestId: "req_abc",
      entityType: "PROMPT_INJECTION",
      statusCode: 400,
      page: 2,
      limit: 100,
    });
  });

  it("reports invalid dates, reversed ranges, outcomes, and entities", () => {
    expect(parseAuditFilters(params({ from: "not-a-date" })).error).toBe(
      "Invalid start date.",
    );
    expect(
      parseAuditFilters(params({ from: "2026-12-05", to: "2026-12-01" })).error,
    ).toBe("Start date must be before the end date.");
    expect(parseAuditFilters(params({ outcome: "exploded" })).error).toBe(
      "Invalid outcome filter.",
    );
    expect(parseAuditFilters(params({ entityType: "NOT_REAL" })).error).toBe(
      "Invalid entity type filter.",
    );
    expect(parseAuditFilters(params({ statusCode: "42" })).error).toBe(
      "Status code must be between 100 and 599.",
    );
  });

  it("serialises filters for links, optionally including paging", () => {
    const { filters } = parseAuditFilters(
      params({ outcome: "allowed", page: "3", limit: "25" }),
    );

    const withoutPaging = auditFilterParams(filters);
    expect(withoutPaging.get("outcome")).toBe("allowed");
    expect(withoutPaging.get("page")).toBeNull();

    const withPaging = auditFilterParams(filters, { includePaging: true });
    expect(withPaging.get("page")).toBe("3");
    expect(withPaging.get("limit")).toBe("25");
  });
});

describe("audit query building", () => {
  it("scopes to the project and applies date boundaries", () => {
    const { filters } = parseAuditFilters(
      params({ from: "2026-12-01", to: "2026-12-02" }),
    );
    const where = buildAuditWhere("proj_1", filters);

    expect(where.projectId).toBe("proj_1");
    expect(where.createdAt).toEqual({
      gte: new Date("2026-12-01T00:00:00.000Z"),
      lte: new Date("2026-12-02T23:59:59.999Z"),
    });
  });

  it("applies outcome, entity, request, and status filters", () => {
    const { filters } = parseAuditFilters(
      params({
        outcome: "redacted",
        entityType: "EMAIL_ADDRESS",
        requestId: "req_1",
        statusCode: "200",
      }),
    );
    const where = buildAuditWhere("proj_1", filters);

    expect(where.outcome).toBe("redacted");
    expect(where.entityTypesJson).toEqual({ array_contains: "EMAIL_ADDRESS" });
    expect(where.requestId).toBe("req_1");
    expect(where.statusCode).toBe(200);
  });
});

describe("audit serialization and export safety", () => {
  const record: AuditEventRecord = {
    id: "evt_1",
    requestId: "req_1",
    apiKeyId: "key_1",
    provider: "openai",
    model: "gpt-4.1-mini",
    outcome: "redacted",
    statusCode: 200,
    piiDetected: true,
    dlpAction: "redact",
    violationCount: 2,
    entityTypesJson: ["PROMPT_INJECTION", "EMAIL_ADDRESS", "EMAIL_ADDRESS", 42],
    latencyMs: 120,
    dlpLatencyMs: 10,
    upstreamLatencyMs: 100,
    errorCode: null,
    budgetPeriod: null,
    budgetLimit: null,
    budgetUsed: null,
    loopFingerprint: null,
    loopAction: null,
    loopRepeatCount: null,
    loopWindowSeconds: null,
    loopCooldownUntil: null,
    createdAt: new Date("2026-12-10T10:00:00.000Z"),
    apiKey: { maskedKey: "gate_live_abcd…1234" },
  };

  it("normalises entity types and exposes only metadata", () => {
    const view = serializeAuditEvent(record);

    expect(view.entityTypes).toEqual(["EMAIL_ADDRESS", "PROMPT_INJECTION"]);
    expect(view.apiKeyMasked).toBe("gate_live_abcd…1234");
    expect(view.createdAt).toBe("2026-12-10T10:00:00.000Z");
    expect(Object.keys(view)).not.toContain("content");
    expect(Object.keys(view)).not.toContain("prompt");
  });

  it("escapes CSV cells and neutralises formula injection", () => {
    expect(csvCell('a,b"c')).toBe('"a,b""c"');
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(null)).toBe("");
  });

  it("includes a metadata preamble and one row per event", () => {
    const { filters } = parseAuditFilters(params({ outcome: "redacted" }));
    const view: AuditEventView = serializeAuditEvent(record);
    const csv = buildAuditCsv({
      project: { id: "proj_1", name: "Acme / Prod" },
      filters,
      generatedAt: new Date("2026-12-10T12:00:00.000Z"),
      totalMatching: 1,
      events: [view],
    });

    expect(csv).toContain("# Occludra Cloud audit export");
    expect(csv).toContain("# Project: Acme / Prod (proj_1)");
    expect(csv).toContain("# Generated: 2026-12-10T12:00:00.000Z");
    expect(csv).toContain("# Filters: outcome=redacted");
    expect(csv).toContain("created_at,request_id,api_key_id");
    expect(csv).toContain("error_code,budget_period,budget_limit,budget_used");
    expect(csv).toContain("EMAIL_ADDRESS|PROMPT_INJECTION");
    expect(csv).not.toContain("sk-live");
  });

  it("builds a safe filename with the project and date range", () => {
    const { filters } = parseAuditFilters(
      params({ from: "2026-12-01", to: "2026-12-02" }),
    );
    expect(buildAuditFilename("Acme / Prod", filters, "csv")).toBe(
      "audit-acme-prod-2026-12-01-to-2026-12-02.csv",
    );
    expect(buildAuditFilename("  ", { page: 1, limit: 50 }, "json")).toBe(
      "audit-project-start-to-latest.json",
    );
  });
});

describe("audit ingestion validation and auth", () => {
  const originalSecret = process.env.AUDIT_INGEST_SECRET;

  beforeAll(() => {
    process.env.AUDIT_INGEST_SECRET = "test-ingest-secret-with-entropy";
  });

  afterAll(() => {
    if (originalSecret === undefined) {
      delete process.env.AUDIT_INGEST_SECRET;
    } else {
      process.env.AUDIT_INGEST_SECRET = originalSecret;
    }
  });

  const validEvent = {
    projectId: "proj_1",
    requestId: "req_1",
    outcome: "allowed",
    statusCode: 200,
  };

  it("accepts a minimal event and applies defaults", () => {
    const parsed = auditIngestSchema.parse({ events: [validEvent] });
    const event = parsed.events[0];

    expect(event.piiDetected).toBe(false);
    expect(event.violationCount).toBe(0);
    expect(event.entityTypes).toEqual([]);
    expect(event.provider).toBeNull();
  });

  it("accepts a blocked_budget event with a metadata-only snapshot", () => {
    const parsed = auditIngestSchema.parse({
      events: [
        {
          ...validEvent,
          outcome: "blocked_budget",
          statusCode: 429,
          budgetPeriod: "daily",
          budgetLimit: 3,
          budgetUsed: 3,
        },
      ],
    });
    const event = parsed.events[0];

    expect(event.outcome).toBe("blocked_budget");
    expect(event.budgetPeriod).toBe("daily");
    expect(event.budgetLimit).toBe(3);
    expect(event.budgetUsed).toBe(3);

    expect(
      auditIngestSchema.safeParse({
        events: [{ ...validEvent, budgetPeriod: "weekly" }],
      }).success,
    ).toBe(false);
  });

  it("rejects raw content, unknown outcomes, and invalid latency", () => {
    expect(
      auditIngestSchema.safeParse({
        events: [{ ...validEvent, prompt: "secret customer text" }],
      }).success,
    ).toBe(false);

    expect(
      auditIngestSchema.safeParse({
        events: [{ ...validEvent, outcome: "exploded" }],
      }).success,
    ).toBe(false);

    expect(
      auditIngestSchema.safeParse({
        events: [{ ...validEvent, latencyMs: -1 }],
      }).success,
    ).toBe(false);
  });

  it("checks the server-only ingest secret in constant time", () => {
    expect(isAuditIngestConfigured()).toBe(true);
    expect(verifyAuditIngestSecret("test-ingest-secret-with-entropy")).toBe(true);
    expect(verifyAuditIngestSecret("wrong-secret")).toBe(false);
    expect(verifyAuditIngestSecret("")).toBe(false);
    expect(verifyAuditIngestSecret(null)).toBe(false);
  });
});

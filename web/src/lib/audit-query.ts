import { DLP_ENTITY_IDS } from "@/lib/dlp-entities";

import { isAuditOutcome, type AuditOutcome } from "./audit-outcomes";

export const DEFAULT_AUDIT_PAGE_SIZE = 50;
export const MAX_AUDIT_PAGE_SIZE = 100;

export type AuditFilters = {
  from?: string;
  to?: string;
  outcome?: AuditOutcome;
  provider?: string;
  model?: string;
  requestId?: string;
  entityType?: string;
  statusCode?: number;
  page: number;
  limit: number;
};

export type ParsedAuditFilters = {
  filters: AuditFilters;
  error: string | null;
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_ENTITY_TYPES = new Set<string>(DLP_ENTITY_IDS);

export function parseAuditDate(value: string, endOfDay: boolean): Date | null {
  if (DATE_ONLY.test(value)) {
    const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    return fallback;
  }
  return Math.min(Math.max(parsed, min), max);
}

/**
 * Parse explorer filters from URL search params. Invalid values are reported
 * (first error) instead of silently changing the query.
 */
export function parseAuditFilters(params: URLSearchParams): ParsedAuditFilters {
  const get = (key: string): string | undefined => {
    const value = params.get(key)?.trim();
    return value && value.length > 0 ? value : undefined;
  };

  const errors: string[] = [];
  const filters: AuditFilters = {
    page: clampInt(params.get("page"), 1, 1, 100_000),
    limit: clampInt(params.get("limit"), DEFAULT_AUDIT_PAGE_SIZE, 1, MAX_AUDIT_PAGE_SIZE),
  };

  const from = get("from");
  const to = get("to");
  if (from) {
    if (from.length > 40 || !parseAuditDate(from, false)) {
      errors.push("Invalid start date.");
    } else {
      filters.from = from;
    }
  }
  if (to) {
    if (to.length > 40 || !parseAuditDate(to, true)) {
      errors.push("Invalid end date.");
    } else {
      filters.to = to;
    }
  }
  if (from && to && filters.from && filters.to) {
    const start = parseAuditDate(from, false);
    const end = parseAuditDate(to, true);
    if (start && end && start.getTime() > end.getTime()) {
      errors.push("Start date must be before the end date.");
    }
  }

  const outcome = get("outcome");
  if (outcome) {
    if (!isAuditOutcome(outcome)) {
      errors.push("Invalid outcome filter.");
    } else {
      filters.outcome = outcome;
    }
  }

  const provider = get("provider");
  if (provider) {
    if (provider.length > 50) {
      errors.push("Provider filter is too long.");
    } else {
      filters.provider = provider;
    }
  }

  const model = get("model");
  if (model) {
    if (model.length > 120) {
      errors.push("Model filter is too long.");
    } else {
      filters.model = model;
    }
  }

  const requestId = get("requestId");
  if (requestId) {
    if (requestId.length > 128) {
      errors.push("Request id filter is too long.");
    } else {
      filters.requestId = requestId;
    }
  }

  const entityType = get("entityType");
  if (entityType) {
    if (!ALLOWED_ENTITY_TYPES.has(entityType)) {
      errors.push("Invalid entity type filter.");
    } else {
      filters.entityType = entityType;
    }
  }

  const statusCode = get("statusCode");
  if (statusCode) {
    const parsed = Number.parseInt(statusCode, 10);
    if (Number.isNaN(parsed) || parsed < 100 || parsed > 599) {
      errors.push("Status code must be between 100 and 599.");
    } else {
      filters.statusCode = parsed;
    }
  }

  return { filters, error: errors[0] ?? null };
}

/** Rebuild a query string for pagination links and export downloads. */
export function auditFilterParams(
  filters: AuditFilters,
  options: { includePaging?: boolean } = {},
): URLSearchParams {
  const params = new URLSearchParams();

  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.outcome) params.set("outcome", filters.outcome);
  if (filters.provider) params.set("provider", filters.provider);
  if (filters.model) params.set("model", filters.model);
  if (filters.requestId) params.set("requestId", filters.requestId);
  if (filters.entityType) params.set("entityType", filters.entityType);
  if (filters.statusCode) params.set("statusCode", String(filters.statusCode));

  if (options.includePaging) {
    params.set("page", String(filters.page));
    params.set("limit", String(filters.limit));
  }

  return params;
}

export function buildAuditExportHref(
  projectId: string,
  filters: AuditFilters,
  format: "csv" | "json",
): string {
  const params = auditFilterParams(filters);
  params.set("format", format);
  const query = params.toString();
  return `/api/projects/${projectId}/audit-events/export${query ? `?${query}` : ""}`;
}

/** Convert Next.js `searchParams` into URLSearchParams (first value wins). */
export function searchParamsToURLSearchParams(
  searchParams: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === "string") {
      params.set(key, first);
    }
  }

  return params;
}

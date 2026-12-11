const HEALTH_TIMEOUT_MS = 2500;
const DETAIL_MAX_LENGTH = 160;

export type HealthState =
  | "healthy"
  | "degraded"
  | "unreachable"
  | "not_configured";

export type HealthCheck = {
  id: "gateway" | "presidio";
  label: string;
  state: HealthState;
  httpStatus: number | null;
  /** Reported service status, e.g. "healthy" or "ok". */
  reportedStatus: string | null;
  detail: string | null;
  /** Gateway-only: Presidio check reported by the gateway itself. */
  presidioCheck: string | null;
};

export type HealthSnapshot = {
  checks: HealthCheck[];
  /** True when a configured dependency is not healthy. */
  hasWarning: boolean;
  /** True when the gateway reports Presidio unavailable (fail-closed mode). */
  presidioDown: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStatus(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= 40
    ? value
    : null;
}

function readChecks(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function truncate(value: string): string {
  return value.length > DETAIL_MAX_LENGTH
    ? `${value.slice(0, DETAIL_MAX_LENGTH)}…`
    : value;
}

function stateFrom(
  reachable: boolean,
  reportedStatus: string | null,
  httpStatus: number | null,
): HealthState {
  if (!reachable) {
    return "unreachable";
  }
  if (httpStatus !== null && httpStatus >= 400) {
    return "degraded";
  }
  if (reportedStatus === null) {
    return "degraded";
  }
  return reportedStatus === "healthy" || reportedStatus === "ok"
    ? "healthy"
    : "degraded";
}

async function probe(
  id: HealthCheck["id"],
  label: string,
  configuredUrl: string | undefined,
): Promise<HealthCheck> {
  const url = configuredUrl?.trim();
  if (!url) {
    return {
      id,
      label,
      state: "not_configured",
      httpStatus: null,
      reportedStatus: null,
      detail: "No health URL configured.",
      presidioCheck: null,
    };
  }

  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });

    const body: unknown = await response.json().catch(() => null);
    const record = isRecord(body) ? body : null;
    const reportedStatus = readStatus(record?.status);
    const checks = readChecks(record?.checks);
    const presidioCheck =
      id === "gateway" ? readStatus(checks?.presidio) : null;

    return {
      id,
      label,
      state: stateFrom(true, reportedStatus, response.status),
      httpStatus: response.status,
      reportedStatus,
      detail:
        response.status >= 400
          ? truncate(`HTTP ${response.status} from ${new URL(url).host}`)
          : null,
      presidioCheck,
    };
  } catch (error) {
    const detail =
      error instanceof Error && error.name === "TimeoutError"
        ? `Timed out after ${HEALTH_TIMEOUT_MS} ms.`
        : "Request failed.";

    return {
      id,
      label,
      state: "unreachable",
      httpStatus: null,
      reportedStatus: null,
      detail,
      presidioCheck: null,
    };
  }
}

/**
 * Server-only health probe for the configured gateway/Presidio URLs. URLs come
 * from environment variables only (never user input), so this cannot be used
 * as an SSRF pivot. Failures degrade to a card state instead of throwing.
 */
export async function getHealthSnapshot(): Promise<HealthSnapshot> {
  const checks = await Promise.all([
    probe("gateway", "Gateway", process.env.GATEWAY_HEALTH_URL),
    probe("presidio", "Presidio DLP", process.env.PRESIDIO_HEALTH_URL),
  ]);

  const gateway = checks[0];
  const presidioDown =
    gateway?.state !== "not_configured" &&
    gateway?.presidioCheck !== null &&
    gateway?.presidioCheck !== undefined &&
    gateway.presidioCheck !== "ok";

  const hasWarning = checks.some(
    (check) => check.state === "unreachable" || check.state === "degraded",
  );

  return { checks, hasWarning, presidioDown };
}

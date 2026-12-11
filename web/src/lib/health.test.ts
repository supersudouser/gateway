import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getHealthSnapshot } from "./health";

const ORIGINAL_GATEWAY = process.env.GATEWAY_HEALTH_URL;
const ORIGINAL_PRESIDIO = process.env.PRESIDIO_HEALTH_URL;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  delete process.env.GATEWAY_HEALTH_URL;
  delete process.env.PRESIDIO_HEALTH_URL;
});

afterEach(() => {
  if (ORIGINAL_GATEWAY === undefined) {
    delete process.env.GATEWAY_HEALTH_URL;
  } else {
    process.env.GATEWAY_HEALTH_URL = ORIGINAL_GATEWAY;
  }

  if (ORIGINAL_PRESIDIO === undefined) {
    delete process.env.PRESIDIO_HEALTH_URL;
  } else {
    process.env.PRESIDIO_HEALTH_URL = ORIGINAL_PRESIDIO;
  }

  vi.unstubAllGlobals();
});

describe("health snapshot", () => {
  it("reports not configured without making network calls", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const snapshot = await getHealthSnapshot();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(snapshot.checks.map((check) => check.state)).toEqual([
      "not_configured",
      "not_configured",
    ]);
    expect(snapshot.hasWarning).toBe(false);
    expect(snapshot.presidioDown).toBe(false);
  });

  it("treats request failures as unreachable without throwing", async () => {
    process.env.GATEWAY_HEALTH_URL = "http://gateway.invalid/health";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connect ECONNREFUSED");
      }),
    );

    const snapshot = await getHealthSnapshot();
    const gateway = snapshot.checks[0];

    expect(gateway?.state).toBe("unreachable");
    expect(gateway?.detail).toBe("Request failed.");
    expect(snapshot.hasWarning).toBe(true);
  });

  it("flags a gateway-reported Presidio failure as fail-closed", async () => {
    process.env.GATEWAY_HEALTH_URL = "http://gateway.local/health";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          {
            status: "degraded",
            checks: { presidio: "unreachable" },
            providers: ["openai"],
            check_ms: 12,
          },
          207,
        ),
      ),
    );

    const snapshot = await getHealthSnapshot();
    const gateway = snapshot.checks[0];

    expect(gateway?.state).toBe("degraded");
    expect(gateway?.presidioCheck).toBe("unreachable");
    expect(snapshot.presidioDown).toBe(true);
    expect(snapshot.hasWarning).toBe(true);
  });

  it("reports healthy services and clears the warning", async () => {
    process.env.GATEWAY_HEALTH_URL = "http://gateway.local/health";
    process.env.PRESIDIO_HEALTH_URL = "http://presidio.local/health";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("presidio")) {
          return jsonResponse({ status: "ok", recognizers: 12, entities: ["EMAIL_ADDRESS"] });
        }
        return jsonResponse({
          status: "healthy",
          checks: { presidio: "ok" },
          providers: ["openai"],
          check_ms: 5,
        });
      }),
    );

    const snapshot = await getHealthSnapshot();

    expect(snapshot.checks.map((check) => check.state)).toEqual([
      "healthy",
      "healthy",
    ]);
    expect(snapshot.presidioDown).toBe(false);
    expect(snapshot.hasWarning).toBe(false);
  });

  it("degrades gracefully on non-JSON or error responses", async () => {
    process.env.GATEWAY_HEALTH_URL = "http://gateway.local/health";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not json", { status: 500 })),
    );

    const snapshot = await getHealthSnapshot();
    const gateway = snapshot.checks[0];

    expect(gateway?.state).toBe("degraded");
    expect(gateway?.httpStatus).toBe(500);
    expect(gateway?.reportedStatus).toBeNull();
    expect(gateway?.detail).toContain("HTTP 500");
  });
});

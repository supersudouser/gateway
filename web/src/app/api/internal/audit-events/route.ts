import { NextResponse } from "next/server";

import { handleApiError, jsonError, readJsonBody } from "@/lib/api";
import { isAuditIngestConfigured, verifyAuditIngestSecret } from "@/lib/audit";
import { ingestAuditEvents } from "@/lib/services/audit-events";
import { auditIngestSchema } from "@/lib/validators/audit";

/**
 * Server-to-server audit ingestion for the gateway data plane.
 * Auth: `Authorization: Bearer <AUDIT_INGEST_SECRET>` (server-only env var).
 * Not session-based and never called from the browser.
 */
export async function POST(request: Request) {
  if (!isAuditIngestConfigured()) {
    return jsonError("Audit ingestion is not configured.", 503);
  }

  const authorization = request.headers.get("authorization") ?? "";
  const secret = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";

  if (!verifyAuditIngestSecret(secret)) {
    return jsonError("Unauthorized.", 401);
  }

  const body = await readJsonBody(request);
  if ("response" in body) {
    return body.response;
  }

  const parsed = auditIngestSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Invalid audit payload.", 400, parsed.error.flatten());
  }

  try {
    const result = await ingestAuditEvents(parsed.data);
    return NextResponse.json(result, { status: 202 });
  } catch (error) {
    return handleApiError(error);
  }
}

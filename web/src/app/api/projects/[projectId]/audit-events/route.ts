import { NextResponse, type NextRequest } from "next/server";

import { handleApiError, isValidId, jsonError, unauthorized } from "@/lib/api";
import { auth } from "@/lib/auth";
import { parseAuditFilters } from "@/lib/audit-query";
import { listAuditEventsForUser } from "@/lib/services/audit-events";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) {
    return unauthorized();
  }

  const { projectId } = await context.params;
  if (!isValidId(projectId)) {
    return jsonError("Invalid project id.", 400);
  }

  const { filters, error } = parseAuditFilters(request.nextUrl.searchParams);
  if (error) {
    return jsonError(error, 400);
  }

  try {
    const result = await listAuditEventsForUser(session.user.id, projectId, filters);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

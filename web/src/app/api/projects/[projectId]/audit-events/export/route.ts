import { NextResponse, type NextRequest } from "next/server";

import { handleApiError, isValidId, jsonError, unauthorized } from "@/lib/api";
import { auth } from "@/lib/auth";
import { buildAuditCsv, buildAuditFilename } from "@/lib/audit";
import { parseAuditFilters } from "@/lib/audit-query";
import { exportAuditEventsForUser } from "@/lib/services/audit-events";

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

  const formatParam = request.nextUrl.searchParams.get("format") ?? "csv";
  if (formatParam !== "csv" && formatParam !== "json") {
    return jsonError("Format must be 'csv' or 'json'.", 400);
  }
  const format = formatParam;

  try {
    const data = await exportAuditEventsForUser(session.user.id, projectId, filters);
    const generatedAt = new Date();
    const filename = buildAuditFilename(data.project.name, filters, format);

    const metadata = {
      generatedAt: generatedAt.toISOString(),
      project: data.project,
      filters: {
        from: filters.from ?? null,
        to: filters.to ?? null,
        outcome: filters.outcome ?? null,
        provider: filters.provider ?? null,
        model: filters.model ?? null,
        requestId: filters.requestId ?? null,
        entityType: filters.entityType ?? null,
        statusCode: filters.statusCode ?? null,
      },
      rowCount: data.events.length,
      totalMatching: data.totalMatching,
      truncated: data.truncated,
    };

    const headers = {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Audit-Row-Count": String(data.events.length),
    };

    if (format === "json") {
      return NextResponse.json(
        { metadata, events: data.events },
        { headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } },
      );
    }

    const csv = buildAuditCsv({
      project: data.project,
      filters,
      generatedAt,
      totalMatching: data.totalMatching,
      events: data.events,
    });

    return new NextResponse(csv, {
      headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

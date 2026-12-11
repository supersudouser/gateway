import { NextResponse, type NextRequest } from "next/server";

import { handleApiError, isValidId, jsonError, unauthorized } from "@/lib/api";
import { auth } from "@/lib/auth";
import { getProjectUsage } from "@/lib/services/usage";
import { parseUsageRange } from "@/lib/usage";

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

  const { range, error } = parseUsageRange(request.nextUrl.searchParams.get("range"));
  if (error) {
    return jsonError(error, 400);
  }

  try {
    const usage = await getProjectUsage(session.user.id, projectId, range);
    return NextResponse.json(usage, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

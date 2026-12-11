import { NextResponse } from "next/server";

import {
  handleApiError,
  isValidId,
  jsonError,
  readJsonBody,
  unauthorized,
} from "@/lib/api";
import { auth } from "@/lib/auth";
import {
  getProjectLoopForUser,
  updateProjectLoopForUser,
} from "@/lib/services/loop-protection";
import { parseUsageRange } from "@/lib/usage";
import { updateLoopProtectionSchema } from "@/lib/validators/loop-protection";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function GET(request: Request, context: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) {
    return unauthorized();
  }

  const { projectId } = await context.params;
  if (!isValidId(projectId)) {
    return jsonError("Invalid project id.", 400);
  }

  const url = new URL(request.url);
  const { range, error } = parseUsageRange(url.searchParams.get("range"));
  if (error) {
    return jsonError(error, 400);
  }

  try {
    const loop = await getProjectLoopForUser(session.user.id, projectId, range);
    return NextResponse.json({ loop }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) {
    return unauthorized();
  }

  const { projectId } = await context.params;
  if (!isValidId(projectId)) {
    return jsonError("Invalid project id.", 400);
  }

  const url = new URL(request.url);
  const { range, error } = parseUsageRange(url.searchParams.get("range"));
  if (error) {
    return jsonError(error, 400);
  }

  const body = await readJsonBody(request);
  if ("response" in body) {
    return body.response;
  }

  const parsed = updateLoopProtectionSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Invalid loop protection data.", 400, parsed.error.flatten());
  }

  try {
    const loop = await updateProjectLoopForUser(
      session.user.id,
      projectId,
      parsed.data,
      range,
    );
    return NextResponse.json({ loop });
  } catch (error) {
    return handleApiError(error);
  }
}

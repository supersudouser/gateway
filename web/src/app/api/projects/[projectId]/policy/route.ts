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
  getDlpPolicyForUser,
  updateDlpPolicyForUser,
} from "@/lib/services/dlp-policies";
import { updateDlpPolicySchema } from "@/lib/validators/policy";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) {
    return unauthorized();
  }

  const { projectId } = await context.params;
  if (!isValidId(projectId)) {
    return jsonError("Invalid project id.", 400);
  }

  try {
    const policy = await getDlpPolicyForUser(session.user.id, projectId);
    return NextResponse.json({ policy });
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

  const body = await readJsonBody(request);
  if ("response" in body) {
    return body.response;
  }

  const parsed = updateDlpPolicySchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Invalid policy data.", 400, parsed.error.flatten());
  }

  try {
    const policy = await updateDlpPolicyForUser(session.user.id, projectId, parsed.data);
    return NextResponse.json({ policy });
  } catch (error) {
    return handleApiError(error);
  }
}

import { NextResponse } from "next/server";

import { handleApiError, isValidId, jsonError, unauthorized } from "@/lib/api";
import { auth } from "@/lib/auth";
import { rotateGatewayKeyForUser } from "@/lib/services/gateway-keys";

type RouteContext = { params: Promise<{ projectId: string; keyId: string }> };

export async function POST(_request: Request, context: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) {
    return unauthorized();
  }

  const { projectId, keyId } = await context.params;
  if (!isValidId(projectId) || !isValidId(keyId)) {
    return jsonError("Invalid project or key id.", 400);
  }

  try {
    const result = await rotateGatewayKeyForUser(session.user.id, projectId, keyId);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error);
  }
}

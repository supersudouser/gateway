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
  createGatewayKeyForUser,
  listGatewayKeysForUser,
} from "@/lib/services/gateway-keys";
import { createGatewayKeySchema } from "@/lib/validators/keys";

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
    const keys = await listGatewayKeysForUser(session.user.id, projectId);
    return NextResponse.json({ keys });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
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

  const parsed = createGatewayKeySchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Invalid key data.", 400, parsed.error.flatten());
  }

  try {
    // `rawKey` is returned exactly once; only the masked preview is listed later.
    const result = await createGatewayKeyForUser(session.user.id, projectId, parsed.data);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

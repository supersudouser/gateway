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
  listProviderCredentialsForUser,
  upsertProviderCredentialForUser,
} from "@/lib/services/provider-credentials";
import { updateProviderCredentialSchema } from "@/lib/validators/providers";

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
    const credentials = await listProviderCredentialsForUser(session.user.id, projectId);
    return NextResponse.json({ credentials });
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

  const parsed = updateProviderCredentialSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Invalid provider data.", 400, parsed.error.flatten());
  }

  try {
    const credential = await upsertProviderCredentialForUser(
      session.user.id,
      projectId,
      parsed.data,
    );
    return NextResponse.json({ credential });
  } catch (error) {
    return handleApiError(error);
  }
}

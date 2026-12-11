import { NextResponse, type NextRequest } from "next/server";

import { forbidden, jsonError, readJsonBody, unauthorized } from "@/lib/api";
import { auth } from "@/lib/auth";
import { ConflictError, ForbiddenError } from "@/lib/errors";
import { createTeamForUser, listTeamsForUser } from "@/lib/services/teams";
import { createTeamSchema } from "@/lib/validators/team";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return unauthorized();
  }

  const orgId = request.nextUrl.searchParams.get("orgId")?.trim();
  if (!orgId || orgId.length > 64) {
    return jsonError("A valid organization id is required.", 400);
  }

  try {
    const teams = await listTeamsForUser(session.user.id, orgId);
    return NextResponse.json({ teams });
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return forbidden(error.message);
    }
    throw error;
  }
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return unauthorized();
  }

  const body = await readJsonBody(request);
  if ("response" in body) {
    return body.response;
  }

  const parsed = createTeamSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Invalid team data.", 400, parsed.error.flatten());
  }

  try {
    const team = await createTeamForUser(session.user.id, parsed.data);
    return NextResponse.json({ team }, { status: 201 });
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return forbidden(error.message);
    }
    if (error instanceof ConflictError) {
      return jsonError(error.message, error.status);
    }
    throw error;
  }
}

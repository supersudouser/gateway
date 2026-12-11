import { NextResponse, type NextRequest } from "next/server";

import { forbidden, jsonError, readJsonBody, unauthorized } from "@/lib/api";
import { auth } from "@/lib/auth";
import { ForbiddenError } from "@/lib/errors";
import { createProjectForUser, listProjectsForUser } from "@/lib/services/projects";
import { createProjectSchema } from "@/lib/validators/project";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return unauthorized();
  }

  const orgId = request.nextUrl.searchParams.get("orgId")?.trim() || undefined;
  if (orgId && orgId.length > 64) {
    return jsonError("Invalid organization id.", 400);
  }

  try {
    const projects = await listProjectsForUser(session.user.id, orgId);
    return NextResponse.json({ projects });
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

  const parsed = createProjectSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Invalid project data.", 400, parsed.error.flatten());
  }

  try {
    const project = await createProjectForUser(session.user.id, parsed.data);
    return NextResponse.json({ project }, { status: 201 });
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return forbidden(error.message);
    }
    throw error;
  }
}

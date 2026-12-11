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
  getProjectBudgetForUser,
  updateProjectBudgetForUser,
} from "@/lib/services/budgets";
import { updateBudgetSchema } from "@/lib/validators/budget";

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
    const budget = await getProjectBudgetForUser(session.user.id, projectId);
    return NextResponse.json({ budget }, { headers: { "Cache-Control": "no-store" } });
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

  const parsed = updateBudgetSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Invalid budget data.", 400, parsed.error.flatten());
  }

  try {
    const budget = await updateProjectBudgetForUser(
      session.user.id,
      projectId,
      parsed.data,
    );
    return NextResponse.json({ budget });
  } catch (error) {
    return handleApiError(error);
  }
}

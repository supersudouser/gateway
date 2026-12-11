import { NextResponse } from "next/server";

import { jsonError, readJsonBody, unauthorized } from "@/lib/api";
import { auth } from "@/lib/auth";
import {
  createOrganizationForUser,
  listOrganizationsForUser,
} from "@/lib/services/organizations";
import { createOrganizationSchema } from "@/lib/validators/org";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return unauthorized();
  }

  const organizations = await listOrganizationsForUser(session.user.id);
  return NextResponse.json({ organizations });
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

  const parsed = createOrganizationSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Invalid organization data.", 400, parsed.error.flatten());
  }

  const organization = await createOrganizationForUser(session.user.id, parsed.data);
  return NextResponse.json({ organization }, { status: 201 });
}

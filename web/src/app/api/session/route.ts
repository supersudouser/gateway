import { NextResponse } from "next/server";

import { unauthorized } from "@/lib/api";
import { auth } from "@/lib/auth";
import { listOrganizationsForUser } from "@/lib/services/organizations";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return unauthorized();
  }

  const organizations = await listOrganizationsForUser(session.user.id);

  return NextResponse.json({
    user: {
      id: session.user.id,
      email: session.user.email ?? "",
      name: session.user.name ?? null,
    },
    organizations,
  });
}

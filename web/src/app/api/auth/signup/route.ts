import { NextResponse } from "next/server";

import { jsonError, readJsonBody } from "@/lib/api";
import { EmailInUseError } from "@/lib/errors";
import { registerUser } from "@/lib/services/users";
import { signupSchema } from "@/lib/validators/auth";

/**
 * Public signup endpoint. Passwords are hashed server-side and never returned.
 * The same service backs the /signup page's server action.
 */
export async function POST(request: Request) {
  const body = await readJsonBody(request);
  if ("response" in body) {
    return body.response;
  }

  const parsed = signupSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonError("Invalid signup data.", 400, parsed.error.flatten());
  }

  try {
    const user = await registerUser(parsed.data);
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    if (error instanceof EmailInUseError) {
      return jsonError(error.message, error.status);
    }
    throw error;
  }
}

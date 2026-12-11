import { NextResponse } from "next/server";

import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";

export function jsonError(message: string, status: number, details?: unknown) {
  return NextResponse.json(
    details === undefined ? { error: message } : { error: message, details },
    { status },
  );
}

export function unauthorized() {
  return jsonError("Authentication required.", 401);
}

export function forbidden(message = "You do not have permission to perform this action.") {
  return jsonError(message, 403);
}

/** Map known service-layer errors to JSON responses; rethrow anything else. */
export function handleApiError(error: unknown): NextResponse {
  if (error instanceof ForbiddenError) {
    return forbidden(error.message);
  }
  if (error instanceof NotFoundError) {
    return jsonError(error.message, error.status);
  }
  if (error instanceof ValidationError) {
    return jsonError(error.message, error.status);
  }
  if (error instanceof ConflictError) {
    return jsonError(error.message, error.status);
  }
  throw error;
}

/** Project/key ids are cuids; reject absurd input before hitting the database. */
export function isValidId(value: string): boolean {
  return value.length > 0 && value.length <= 64;
}

export type JsonBodyResult = { data: unknown } | { response: NextResponse };

/** Parse a JSON request body without letting malformed input throw. */
export async function readJsonBody(request: Request): Promise<JsonBodyResult> {
  try {
    return { data: await request.json() };
  } catch {
    return { response: jsonError("Invalid JSON body.", 400) };
  }
}

"use server";

import { AuthError } from "next-auth";
import type { ZodError } from "zod";

import { signIn } from "@/lib/auth";
import { EmailInUseError } from "@/lib/errors";
import { registerUser } from "@/lib/services/users";
import { loginSchema, signupSchema } from "@/lib/validators/auth";

export type AuthFormState = {
  error?: string;
};

function firstValidationError(error: ZodError): string {
  return error.issues[0]?.message ?? "Please check your input.";
}

export async function loginAction(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  void _previousState;

  const parsed = loginSchema.safeParse({
    email: formData.get("email") ?? undefined,
    password: formData.get("password") ?? undefined,
  });

  if (!parsed.success) {
    return { error: firstValidationError(parsed.error) };
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: "/overview",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Invalid email or password." };
    }
    throw error;
  }

  return {};
}

export async function signupAction(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  void _previousState;

  const parsed = signupSchema.safeParse({
    email: formData.get("email") ?? undefined,
    password: formData.get("password") ?? undefined,
    name: formData.get("name") ?? undefined,
  });

  if (!parsed.success) {
    return { error: firstValidationError(parsed.error) };
  }

  try {
    await registerUser(parsed.data);
  } catch (error) {
    if (error instanceof EmailInUseError) {
      return { error: error.message };
    }
    throw error;
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: "/overview",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Account created, but sign-in failed. Please log in." };
    }
    throw error;
  }

  return {};
}

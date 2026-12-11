import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { EmailInUseError } from "@/lib/errors";
import { hashPassword } from "@/lib/password";
import type { SignupInput } from "@/lib/validators/auth";

export type PublicUser = {
  id: string;
  email: string;
  name: string | null;
  createdAt: Date;
};

/**
 * Create a user with a server-side password hash.
 * The raw password is never returned or logged.
 */
export async function registerUser(input: SignupInput): Promise<PublicUser> {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });
  if (existing) {
    throw new EmailInUseError();
  }

  const passwordHash = await hashPassword(input.password);
  const name = input.name && input.name.length > 0 ? input.name : null;

  try {
    return await prisma.user.create({
      data: { email: input.email, passwordHash, name },
      select: { id: true, email: true, name: true, createdAt: true },
    });
  } catch (error) {
    // Handle the race between the existence check and the insert.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new EmailInUseError();
    }
    throw error;
  }
}

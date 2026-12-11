import { Prisma } from "@prisma/client";

import { generateGatewayKey } from "@/lib/api-keys";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import type { CreateGatewayKeyInput } from "@/lib/validators/keys";

import { requireProjectRole } from "./project-access";

export type GatewayKeySummary = {
  id: string;
  name: string;
  keyPrefix: string;
  maskedKey: string;
  status: "active" | "revoked";
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  creator: { id: string; name: string | null; email: string };
};

const gatewayKeySelect = {
  id: true,
  name: true,
  keyPrefix: true,
  maskedKey: true,
  status: true,
  createdAt: true,
  lastUsedAt: true,
  revokedAt: true,
  creator: { select: { id: true, name: true, email: true } },
} satisfies Prisma.GatewayApiKeySelect;

/** Viewing keys requires project membership; secrets are always masked here. */
export async function listGatewayKeysForUser(
  userId: string,
  projectId: string,
): Promise<GatewayKeySummary[]> {
  await requireProjectRole(userId, projectId, "viewer");

  return prisma.gatewayApiKey.findMany({
    where: { projectId },
    select: gatewayKeySelect,
    orderBy: { createdAt: "desc" },
  });
}

/** Create a key and return the raw value exactly once. */
export async function createGatewayKeyForUser(
  userId: string,
  projectId: string,
  input: CreateGatewayKeyInput,
): Promise<{ key: GatewayKeySummary; rawKey: string }> {
  await requireProjectRole(userId, projectId, "member");

  const generated = generateGatewayKey();
  const key = await prisma.gatewayApiKey.create({
    data: {
      projectId,
      name: input.name,
      keyPrefix: generated.keyPrefix,
      keyHash: generated.keyHash,
      maskedKey: generated.maskedKey,
      createdBy: userId,
    },
    select: gatewayKeySelect,
  });

  return { key, rawKey: generated.rawKey };
}

/**
 * Rotate = create a replacement with the same name and revoke the old key in
 * one transaction. The old key stops working immediately.
 */
export async function rotateGatewayKeyForUser(
  userId: string,
  projectId: string,
  keyId: string,
): Promise<{ key: GatewayKeySummary; rawKey: string }> {
  await requireProjectRole(userId, projectId, "member");

  const existing = await prisma.gatewayApiKey.findFirst({
    where: { id: keyId, projectId },
    select: { id: true, name: true, status: true },
  });

  if (!existing) {
    throw new NotFoundError("API key not found.");
  }
  if (existing.status === "revoked") {
    throw new ConflictError("Revoked keys cannot be rotated. Create a new key instead.");
  }

  const generated = generateGatewayKey();

  const key = await prisma.$transaction(async (tx) => {
    await tx.gatewayApiKey.update({
      where: { id: existing.id },
      data: { status: "revoked", revokedAt: new Date() },
    });

    return tx.gatewayApiKey.create({
      data: {
        projectId,
        name: existing.name,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        maskedKey: generated.maskedKey,
        createdBy: userId,
      },
      select: gatewayKeySelect,
    });
  });

  return { key, rawKey: generated.rawKey };
}

export async function revokeGatewayKeyForUser(
  userId: string,
  projectId: string,
  keyId: string,
): Promise<GatewayKeySummary> {
  await requireProjectRole(userId, projectId, "member");

  const existing = await prisma.gatewayApiKey.findFirst({
    where: { id: keyId, projectId },
    select: { id: true, status: true },
  });

  if (!existing) {
    throw new NotFoundError("API key not found.");
  }

  if (existing.status === "revoked") {
    return prisma.gatewayApiKey.findUniqueOrThrow({
      where: { id: existing.id },
      select: gatewayKeySelect,
    });
  }

  return prisma.gatewayApiKey.update({
    where: { id: existing.id },
    data: { status: "revoked", revokedAt: new Date() },
    select: gatewayKeySelect,
  });
}

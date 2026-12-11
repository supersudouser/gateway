import { Prisma } from "@prisma/client";

import { maskProviderKey } from "@/lib/api-keys";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import type { UpdateProviderCredentialInput } from "@/lib/validators/providers";

import { requireProjectRole } from "./project-access";

export type ProviderCredentialSummary = {
  id: string;
  provider: string;
  maskedKey: string;
  status: "active" | "disabled";
  defaultModel: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const credentialSelect = {
  id: true,
  provider: true,
  maskedKey: true,
  status: true,
  defaultModel: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProviderCredentialSelect;

/** Masked metadata only — the encrypted key never leaves the server. */
export async function listProviderCredentialsForUser(
  userId: string,
  projectId: string,
): Promise<ProviderCredentialSummary[]> {
  await requireProjectRole(userId, projectId, "viewer");

  return prisma.providerCredential.findMany({
    where: { projectId },
    select: credentialSelect,
    orderBy: { provider: "asc" },
  });
}

/**
 * Create or update a provider credential. API keys are encrypted before
 * storage; only the masked preview is returned. Creating a credential
 * requires an API key; later calls may update the model or status alone.
 */
export async function upsertProviderCredentialForUser(
  userId: string,
  projectId: string,
  input: UpdateProviderCredentialInput,
): Promise<ProviderCredentialSummary> {
  await requireProjectRole(userId, projectId, "admin");

  const existing = await prisma.providerCredential.findUnique({
    where: { projectId_provider: { projectId, provider: input.provider } },
    select: { id: true },
  });

  if (!existing && !input.apiKey) {
    throw new ValidationError("An API key is required to add a provider.");
  }

  const secretUpdate = input.apiKey
    ? {
        encryptedApiKey: encryptSecret(input.apiKey),
        maskedKey: maskProviderKey(input.apiKey),
      }
    : {};

  return prisma.providerCredential.upsert({
    where: { projectId_provider: { projectId, provider: input.provider } },
    create: {
      projectId,
      provider: input.provider,
      encryptedApiKey: encryptSecret(input.apiKey ?? ""),
      maskedKey: input.apiKey ? maskProviderKey(input.apiKey) : "…",
      defaultModel: input.defaultModel ?? null,
      status: input.status ?? "active",
    },
    update: {
      ...secretUpdate,
      ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
      ...(input.apiKey !== undefined ? { status: input.status ?? "active" } : {}),
      ...(input.apiKey === undefined && input.status !== undefined
        ? { status: input.status }
        : {}),
    },
    select: credentialSelect,
  });
}

/** Server-only helper for the future data-plane integration. */
export function decryptProviderCredential(encryptedApiKey: string): string {
  return decryptSecret(encryptedApiKey);
}

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import {
  DEFAULT_DLP_ENTITIES,
  PROMPT_INJECTION_ENTITY,
  normalizeDlpEntities,
  type DlpEntity,
} from "@/lib/dlp-entities";
import type { UpdateDlpPolicyInput } from "@/lib/validators/policy";

import { requireProjectRole } from "./project-access";

export type DlpPolicySummary = {
  action: "redact" | "block";
  confidenceThreshold: number;
  entities: DlpEntity[];
  promptInjectionAlwaysBlock: true;
  version: number;
  updatedBy: string | null;
  updatedAt: Date | null;
  isDefault: boolean;
};

const policySelect = {
  action: true,
  confidenceThreshold: true,
  entitiesJson: true,
  version: true,
  updatedBy: true,
  updatedAt: true,
} satisfies Prisma.DlpPolicySelect;

const DEFAULT_POLICY: DlpPolicySummary = {
  action: "redact",
  confidenceThreshold: 0.4,
  entities: [...DEFAULT_DLP_ENTITIES],
  promptInjectionAlwaysBlock: true,
  version: 0,
  updatedBy: null,
  updatedAt: null,
  isDefault: true,
};

function readEntities(value: Prisma.JsonValue): DlpEntity[] {
  return Array.isArray(value)
    ? normalizeDlpEntities(value.filter((item): item is string => typeof item === "string"))
    : normalizeDlpEntities([]);
}

function toSummary(
  policy: {
    action: "redact" | "block";
    confidenceThreshold: number;
    entitiesJson: Prisma.JsonValue;
    version: number;
    updatedBy: string | null;
    updatedAt: Date;
  },
): DlpPolicySummary {
  return {
    action: policy.action,
    confidenceThreshold: policy.confidenceThreshold,
    entities: readEntities(policy.entitiesJson),
    promptInjectionAlwaysBlock: true,
    version: policy.version,
    updatedBy: policy.updatedBy,
    updatedAt: policy.updatedAt,
    isDefault: false,
  };
}

export async function getDlpPolicyForUser(
  userId: string,
  projectId: string,
): Promise<DlpPolicySummary> {
  await requireProjectRole(userId, projectId, "viewer");

  const policy = await prisma.dlpPolicy.findUnique({
    where: { projectId },
    select: policySelect,
  });

  return policy ? toSummary(policy) : DEFAULT_POLICY;
}

/**
 * Upsert the project policy. PROMPT_INJECTION is re-asserted on every write
 * regardless of the submitted entity list, and the column is pinned to true.
 */
export async function updateDlpPolicyForUser(
  userId: string,
  projectId: string,
  input: UpdateDlpPolicyInput,
): Promise<DlpPolicySummary> {
  await requireProjectRole(userId, projectId, "member");

  const entities = normalizeDlpEntities([...input.entities, PROMPT_INJECTION_ENTITY]);

  const policy = await prisma.dlpPolicy.upsert({
    where: { projectId },
    create: {
      projectId,
      action: input.action,
      confidenceThreshold: input.confidenceThreshold,
      entitiesJson: entities,
      promptInjectionAlwaysBlock: true,
      version: 1,
      updatedBy: userId,
    },
    update: {
      action: input.action,
      confidenceThreshold: input.confidenceThreshold,
      entitiesJson: entities,
      promptInjectionAlwaysBlock: true,
      version: { increment: 1 },
      updatedBy: userId,
    },
    select: policySelect,
  });

  return toSummary(policy);
}

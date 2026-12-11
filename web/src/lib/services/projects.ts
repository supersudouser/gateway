import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { canManageProjects, type Role } from "@/lib/rbac";
import type { CreateProjectInput } from "@/lib/validators/project";

export type ProjectRecord = {
  id: string;
  orgId: string;
  name: string;
  environment: "dev" | "staging" | "prod";
  createdAt: Date;
  organization: { id: string; name: string };
  team: { id: string; name: string } | null;
};

export async function getMembershipRole(userId: string, orgId: string): Promise<Role | null> {
  const membership = await prisma.membership.findUnique({
    where: { orgId_userId: { orgId, userId } },
    select: { role: true },
  });
  return membership?.role ?? null;
}

/**
 * List projects the user can see. When `orgId` is supplied, membership in that
 * organization is required; otherwise results span every org the user belongs to.
 */
export async function listProjectsForUser(
  userId: string,
  orgId?: string,
): Promise<ProjectRecord[]> {
  if (orgId) {
    const role = await getMembershipRole(userId, orgId);
    if (!role) {
      throw new ForbiddenError("You are not a member of this organization.");
    }

    return prisma.project.findMany({
      where: { orgId },
      select: {
        id: true,
        orgId: true,
        name: true,
        environment: true,
        createdAt: true,
        organization: { select: { id: true, name: true } },
        team: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  const memberships = await prisma.membership.findMany({
    where: { userId },
    select: { orgId: true },
  });
  if (memberships.length === 0) {
    return [];
  }

  return prisma.project.findMany({
    where: { orgId: { in: memberships.map((membership) => membership.orgId) } },
    select: {
      id: true,
      orgId: true,
      name: true,
      environment: true,
      createdAt: true,
      organization: { select: { id: true, name: true } },
      team: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}

/** Creating a project requires owner/admin membership in the target org. */
export async function createProjectForUser(
  userId: string,
  input: CreateProjectInput,
): Promise<ProjectRecord> {
  const role = await getMembershipRole(userId, input.orgId);
  if (!role) {
    throw new ForbiddenError("You are not a member of this organization.");
  }
  if (!canManageProjects(role)) {
    throw new ForbiddenError("Only organization owners and admins can create projects.");
  }

  if (input.teamId) {
    const team = await prisma.team.findUnique({
      where: { id: input.teamId },
      select: { orgId: true },
    });
    if (!team || team.orgId !== input.orgId) {
      throw new ForbiddenError("The selected team does not belong to this organization.");
    }
  }

  return prisma.project.create({
    data: {
      orgId: input.orgId,
      teamId: input.teamId ?? null,
      name: input.name,
      environment: input.environment,
    },
    select: {
      id: true,
      orgId: true,
      name: true,
      environment: true,
      createdAt: true,
      organization: { select: { id: true, name: true } },
      team: { select: { id: true, name: true } },
    },
  });
}

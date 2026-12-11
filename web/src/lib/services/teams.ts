import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { ConflictError, ForbiddenError } from "@/lib/errors";
import { canManageProjects } from "@/lib/rbac";
import { getMembershipRole } from "@/lib/services/projects";
import type { CreateTeamInput } from "@/lib/validators/team";

export type TeamSummary = {
  id: string;
  orgId: string;
  name: string;
  createdAt: Date;
  projectCount: number;
  memberCount: number;
};

export async function listTeamsForUser(
  userId: string,
  orgId: string,
): Promise<TeamSummary[]> {
  const role = await getMembershipRole(userId, orgId);
  if (!role) {
    throw new ForbiddenError("You are not a member of this organization.");
  }

  const teams = await prisma.team.findMany({
    where: { orgId },
    select: {
      id: true,
      orgId: true,
      name: true,
      createdAt: true,
      _count: { select: { projects: true, members: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  return teams.map((team) => ({
    id: team.id,
    orgId: team.orgId,
    name: team.name,
    createdAt: team.createdAt,
    projectCount: team._count.projects,
    memberCount: team._count.members,
  }));
}

/** Creating a team requires owner/admin membership in the target org. */
export async function createTeamForUser(
  userId: string,
  input: CreateTeamInput,
): Promise<TeamSummary> {
  const role = await getMembershipRole(userId, input.orgId);
  if (!role) {
    throw new ForbiddenError("You are not a member of this organization.");
  }
  if (!canManageProjects(role)) {
    throw new ForbiddenError("Only organization owners and admins can create teams.");
  }

  try {
    const team = await prisma.team.create({
      data: { orgId: input.orgId, name: input.name },
      select: { id: true, orgId: true, name: true, createdAt: true },
    });

    return {
      ...team,
      projectCount: 0,
      memberCount: 0,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("A team with this name already exists in the organization.");
    }
    throw error;
  }
}

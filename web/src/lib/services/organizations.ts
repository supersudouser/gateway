import { prisma } from "@/lib/db";
import type { Role } from "@/lib/rbac";
import type { CreateOrganizationInput } from "@/lib/validators/org";

export type OrganizationSummary = {
  id: string;
  name: string;
  role: Role;
  createdAt: Date;
  projectCount: number;
};

export type ProjectSummary = {
  id: string;
  name: string;
  environment: "dev" | "staging" | "prod";
  createdAt: Date;
  team: { id: string; name: string } | null;
};

export type TeamSummary = {
  id: string;
  name: string;
  createdAt: Date;
  projectCount: number;
};

export type OrganizationWithProjects = OrganizationSummary & {
  projects: ProjectSummary[];
  teams: TeamSummary[];
};

export async function listOrganizationsForUser(userId: string): Promise<OrganizationSummary[]> {
  const memberships = await prisma.membership.findMany({
    where: { userId },
    select: {
      role: true,
      organization: {
        select: {
          id: true,
          name: true,
          createdAt: true,
          _count: { select: { projects: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return memberships.map((membership) => ({
    id: membership.organization.id,
    name: membership.organization.name,
    role: membership.role,
    createdAt: membership.organization.createdAt,
    projectCount: membership.organization._count.projects,
  }));
}

export async function listOrganizationsWithProjectsForUser(
  userId: string,
): Promise<OrganizationWithProjects[]> {
  const memberships = await prisma.membership.findMany({
    where: { userId },
    select: {
      role: true,
      organization: {
        select: {
          id: true,
          name: true,
          createdAt: true,
          projects: {
            select: {
              id: true,
              name: true,
              environment: true,
              createdAt: true,
              team: { select: { id: true, name: true } },
            },
            orderBy: { createdAt: "asc" },
          },
          teams: {
            select: {
              id: true,
              name: true,
              createdAt: true,
              _count: { select: { projects: true } },
            },
            orderBy: { createdAt: "asc" },
          },
          _count: { select: { projects: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return memberships.map((membership) => ({
    id: membership.organization.id,
    name: membership.organization.name,
    role: membership.role,
    createdAt: membership.organization.createdAt,
    projectCount: membership.organization._count.projects,
    projects: membership.organization.projects,
    teams: membership.organization.teams.map((team) => ({
      id: team.id,
      name: team.name,
      createdAt: team.createdAt,
      projectCount: team._count.projects,
    })),
  }));
}

/** Create an organization and make the creator its owner, atomically. */
export async function createOrganizationForUser(
  userId: string,
  input: CreateOrganizationInput,
): Promise<OrganizationSummary> {
  return prisma.$transaction(async (tx): Promise<OrganizationSummary> => {
    const organization = await tx.organization.create({
      data: { name: input.name },
      select: { id: true, name: true, createdAt: true },
    });

    await tx.membership.create({
      data: { orgId: organization.id, userId, role: "owner" },
    });

    return {
      ...organization,
      role: "owner",
      projectCount: 0,
    };
  });
}

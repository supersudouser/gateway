import { prisma } from "@/lib/db";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { isAtLeast, type Role } from "@/lib/rbac";

export type ProjectContext = {
  project: {
    id: string;
    orgId: string;
    name: string;
    environment: "dev" | "staging" | "prod";
  };
  organizationName: string;
  role: Role;
};

/**
 * Resolve a project and the caller's role in its organization. Returns null
 * when the project exists but the user is not a member of the owning org.
 */
export async function getProjectContextForUser(
  userId: string,
  projectId: string,
): Promise<ProjectContext | null> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      orgId: true,
      name: true,
      environment: true,
      organization: { select: { name: true } },
    },
  });

  if (!project) {
    return null;
  }

  const membership = await prisma.membership.findUnique({
    where: { orgId_userId: { orgId: project.orgId, userId } },
    select: { role: true },
  });

  if (!membership) {
    return null;
  }

  return {
    project: {
      id: project.id,
      orgId: project.orgId,
      name: project.name,
      environment: project.environment,
    },
    organizationName: project.organization.name,
    role: membership.role,
  };
}

/**
 * Enforce project access with a minimum role. Missing projects are 404;
 * projects owned by another org are 404 to avoid leaking their existence.
 */
export async function requireProjectRole(
  userId: string,
  projectId: string,
  minimum: Role = "viewer",
): Promise<ProjectContext> {
  const context = await getProjectContextForUser(userId, projectId);

  if (!context) {
    throw new NotFoundError("Project not found.");
  }

  if (!isAtLeast(context.role, minimum)) {
    throw new ForbiddenError("Your role does not allow this action.");
  }

  return context;
}

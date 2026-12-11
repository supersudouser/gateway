export type Role = "owner" | "admin" | "member" | "viewer";

const ROLE_RANK: Record<Role, number> = {
  viewer: 1,
  member: 2,
  admin: 3,
  owner: 4,
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  viewer: "Viewer",
};

/** True when `role` is at least as privileged as `minimum`. */
export function isAtLeast(role: Role, minimum: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

/** Creating projects requires owner or admin. */
export function canManageProjects(role: Role): boolean {
  return isAtLeast(role, "admin");
}

/** Members and above can create/rotate/revoke gateway API keys (developer workflow). */
export function canManageGatewayKeys(role: Role): boolean {
  return isAtLeast(role, "member");
}

/** Provider credentials are billing-sensitive: owner/admin only. */
export function canManageProviderCredentials(role: Role): boolean {
  return isAtLeast(role, "admin");
}

/** Members and above can change a project's DLP policy. */
export function canManageDlpPolicy(role: Role): boolean {
  return isAtLeast(role, "member");
}

/** Members and above can change a project's request budget. */
export function canManageBudget(role: Role): boolean {
  return isAtLeast(role, "member");
}

/** Members and above can change a project's loop protection. */
export function canManageLoopProtection(role: Role): boolean {
  return isAtLeast(role, "member");
}

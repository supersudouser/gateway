import { describe, expect, it } from "vitest";

import {
  canManageDlpPolicy,
  canManageGatewayKeys,
  canManageProjects,
  canManageProviderCredentials,
  isAtLeast,
  ROLE_LABELS,
} from "./rbac";

describe("rbac", () => {
  it("orders roles owner > admin > member > viewer", () => {
    expect(isAtLeast("owner", "admin")).toBe(true);
    expect(isAtLeast("admin", "member")).toBe(true);
    expect(isAtLeast("member", "viewer")).toBe(true);
    expect(isAtLeast("viewer", "member")).toBe(false);
    expect(isAtLeast("member", "admin")).toBe(false);
    expect(isAtLeast("admin", "owner")).toBe(false);
  });

  it("allows only owners and admins to manage projects", () => {
    expect(canManageProjects("owner")).toBe(true);
    expect(canManageProjects("admin")).toBe(true);
    expect(canManageProjects("member")).toBe(false);
    expect(canManageProjects("viewer")).toBe(false);
  });

  it("lets members manage gateway keys and the DLP policy but not providers", () => {
    expect(canManageGatewayKeys("member")).toBe(true);
    expect(canManageGatewayKeys("viewer")).toBe(false);
    expect(canManageDlpPolicy("member")).toBe(true);
    expect(canManageDlpPolicy("viewer")).toBe(false);
    expect(canManageProviderCredentials("admin")).toBe(true);
    expect(canManageProviderCredentials("member")).toBe(false);
  });

  it("provides display labels", () => {
    expect(ROLE_LABELS.owner).toBe("Owner");
    expect(ROLE_LABELS.viewer).toBe("Viewer");
  });
});

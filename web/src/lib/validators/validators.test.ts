import { describe, expect, it } from "vitest";

import { emailSchema, passwordSchema, signupSchema } from "./auth";
import { PROMPT_INJECTION_ENTITY, normalizeDlpEntities } from "@/lib/dlp-entities";

import { createOrganizationSchema } from "./org";
import { createProjectSchema } from "./project";
import { updateDlpPolicySchema } from "./policy";
import { updateProviderCredentialSchema } from "./providers";
import { createTeamSchema } from "./team";

describe("auth validators", () => {
  it("normalizes email casing and whitespace", () => {
    expect(emailSchema.parse("  User@Example.COM ")).toBe("user@example.com");
  });

  it("rejects short passwords", () => {
    expect(passwordSchema.safeParse("short").success).toBe(false);
    expect(passwordSchema.safeParse("long-enough").success).toBe(true);
  });

  it("rejects unknown signup fields", () => {
    const result = signupSchema.safeParse({
      email: "user@example.com",
      password: "long-enough",
      isAdmin: true,
    });
    expect(result.success).toBe(false);
  });
});

describe("organization and project validators", () => {
  it("rejects empty organization names", () => {
    expect(createOrganizationSchema.safeParse({ name: "   " }).success).toBe(false);
  });

  it("trims project names and defaults the environment to dev", () => {
    const result = createProjectSchema.parse({ orgId: "org_1", name: "  Chatbot  " });
    expect(result.name).toBe("Chatbot");
    expect(result.environment).toBe("dev");
  });

  it("rejects unknown project environments", () => {
    expect(
      createProjectSchema.safeParse({
        orgId: "org_1",
        name: "Chatbot",
        environment: "production",
      }).success,
    ).toBe(false);
  });

  it("accepts an optional team id on projects", () => {
    const result = createProjectSchema.parse({
      orgId: "org_1",
      name: "Chatbot",
      teamId: "team_1",
    });
    expect(result.teamId).toBe("team_1");
  });

  it("validates team names", () => {
    expect(createTeamSchema.safeParse({ orgId: "org_1", name: "  " }).success).toBe(false);
    expect(createTeamSchema.parse({ orgId: "org_1", name: "  Security  " }).name).toBe(
      "Security",
    );
  });
});

describe("project security validators", () => {
  it("accepts a valid DLP policy and rejects out-of-range thresholds", () => {
    expect(
      updateDlpPolicySchema.safeParse({
        action: "block",
        confidenceThreshold: 0.6,
        entities: ["EMAIL_ADDRESS", "PROMPT_INJECTION"],
      }).success,
    ).toBe(true);

    expect(
      updateDlpPolicySchema.safeParse({
        action: "redact",
        confidenceThreshold: 1.5,
        entities: [],
      }).success,
    ).toBe(false);
  });

  it("rejects attempts to disable prompt injection blocking", () => {
    const result = updateDlpPolicySchema.safeParse({
      action: "redact",
      confidenceThreshold: 0.4,
      entities: ["EMAIL_ADDRESS"],
      promptInjectionAlwaysBlock: false,
    });
    expect(result.success).toBe(false);
  });

  it("rejects unknown DLP entities", () => {
    expect(
      updateDlpPolicySchema.safeParse({
        action: "redact",
        confidenceThreshold: 0.4,
        entities: ["NOT_A_REAL_ENTITY"],
      }).success,
    ).toBe(false);
  });

  it("forces PROMPT_INJECTION into the canonical entity list", () => {
    const entities = normalizeDlpEntities(["EMAIL_ADDRESS", "EMAIL_ADDRESS", "UNKNOWN"]);
    expect(entities).toContain(PROMPT_INJECTION_ENTITY);
    expect(entities.filter((entity) => entity === "EMAIL_ADDRESS")).toHaveLength(1);
    expect(entities).not.toContain("UNKNOWN");
  });

  it("validates provider credentials against the known provider list", () => {
    expect(
      updateProviderCredentialSchema.safeParse({
        provider: "openai",
        apiKey: "sk-test-1234567890",
      }).success,
    ).toBe(true);

    expect(
      updateProviderCredentialSchema.safeParse({
        provider: "not-a-provider",
        apiKey: "sk-test-1234567890",
      }).success,
    ).toBe(false);

    expect(
      updateProviderCredentialSchema.safeParse({ provider: "openai" }).success,
    ).toBe(false);
  });
});

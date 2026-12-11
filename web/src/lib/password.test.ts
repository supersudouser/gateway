import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "./password";

describe("password hashing", () => {
  it("stores a bcrypt hash and verifies it without exposing the raw password", async () => {
    const raw = "correct horse battery staple";
    const hash = await hashPassword(raw);

    expect(hash).not.toContain(raw);
    expect(hash.startsWith("$2")).toBe(true);
    await expect(verifyPassword(raw, hash)).resolves.toBe(true);
    await expect(verifyPassword("wrong password", hash)).resolves.toBe(false);
  });
});

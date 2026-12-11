import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { decryptSecret, encryptSecret, isEncryptionConfigured } from "./crypto";

const TEST_KEY = Buffer.alloc(32, 7).toString("base64");
const originalKey = process.env.APP_ENCRYPTION_KEY;

beforeAll(() => {
  process.env.APP_ENCRYPTION_KEY = TEST_KEY;
});

afterAll(() => {
  if (originalKey === undefined) {
    delete process.env.APP_ENCRYPTION_KEY;
  } else {
    process.env.APP_ENCRYPTION_KEY = originalKey;
  }
});

describe("provider secret encryption", () => {
  it("round-trips a provider key without storing plaintext", () => {
    const plaintext = "sk-live-super-secret-value";
    const encrypted = encryptSecret(plaintext);

    expect(encrypted).not.toContain(plaintext);
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(decryptSecret(encrypted)).toBe(plaintext);
  });

  it("produces a distinct ciphertext per call", () => {
    const first = encryptSecret("sk-same-value-123");
    const second = encryptSecret("sk-same-value-123");
    expect(first).not.toBe(second);
  });

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptSecret("sk-tamper-me");
    const parts = encrypted.split(":");
    const ciphertext = Buffer.from(parts[3], "base64");
    ciphertext[0] ^= 0xff;
    parts[3] = ciphertext.toString("base64");

    expect(() => decryptSecret(parts.join(":"))).toThrow();
  });

  it("reports whether a valid key is configured", () => {
    expect(isEncryptionConfigured()).toBe(true);
  });
});

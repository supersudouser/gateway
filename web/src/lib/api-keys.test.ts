import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  GATEWAY_KEY_PREFIX,
  gatewayKeysMatch,
  generateGatewayKey,
  hashGatewayKey,
  maskGatewayKey,
  maskProviderKey,
} from "./api-keys";

const originalPepper = process.env.GATEWAY_KEY_PEPPER;
const TEST_PEPPER = "test-pepper-with-enough-entropy";

beforeAll(() => {
  process.env.GATEWAY_KEY_PEPPER = TEST_PEPPER;
});

afterAll(() => {
  if (originalPepper === undefined) {
    delete process.env.GATEWAY_KEY_PEPPER;
  } else {
    process.env.GATEWAY_KEY_PEPPER = originalPepper;
  }
});

describe("gateway API keys", () => {
  it("generates a prefixed key with a hash that never contains the raw value", () => {
    const generated = generateGatewayKey();

    expect(generated.rawKey.startsWith(GATEWAY_KEY_PREFIX)).toBe(true);
    expect(generated.keyPrefix).toBe(generated.rawKey.slice(0, 14));
    expect(generated.maskedKey.startsWith(generated.keyPrefix)).toBe(true);
    expect(generated.maskedKey).not.toBe(generated.rawKey);
    expect(generated.keyHash).toHaveLength(64);
    expect(generated.keyHash).not.toContain(generated.rawKey);
  });

  it("verifies the correct key and rejects a different one", () => {
    const generated = generateGatewayKey();

    expect(gatewayKeysMatch(generated.rawKey, generated.keyHash)).toBe(true);
    expect(gatewayKeysMatch(`${generated.rawKey}x`, generated.keyHash)).toBe(false);
    expect(gatewayKeysMatch(generated.rawKey, hashGatewayKey("other-key"))).toBe(false);
    expect(gatewayKeysMatch(generated.rawKey, "")).toBe(false);
  });

  it("masks gateway and provider keys leaving only short previews", () => {
    const raw = "gate_live_abcdefghijklmnopqrstuvwxyz012345";
    expect(maskGatewayKey(raw)).toBe("gate_live_abcd…2345");
    expect(maskProviderKey("sk-1234567890abcdef")).toBe("sk-1…cdef");
    expect(maskProviderKey("short")).toBe("…");
  });

  it("requires a sufficiently long pepper", () => {
    process.env.GATEWAY_KEY_PEPPER = "short";
    expect(() => generateGatewayKey()).toThrow(/GATEWAY_KEY_PEPPER/);
    process.env.GATEWAY_KEY_PEPPER = TEST_PEPPER;
  });
});

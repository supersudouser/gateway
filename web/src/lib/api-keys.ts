/**
 * Gateway API key generation, hashing, and masking. Server-only.
 *
 * Raw keys are shown exactly once at creation. Only an HMAC-SHA256 hash
 * (peppered with GATEWAY_KEY_PEPPER), the key prefix, and a masked preview
 * are persisted. Verification uses a constant-time comparison.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const GATEWAY_KEY_PREFIX = "gate_live_";
const RANDOM_BYTES = 24;
const VISIBLE_PREFIX_LENGTH = 14; // "gate_live_" + 4 characters
const MASK_LAST_CHARS = 4;

export type GeneratedGatewayKey = {
  rawKey: string;
  keyPrefix: string;
  maskedKey: string;
  keyHash: string;
};

function getPepper(): string {
  const pepper = process.env.GATEWAY_KEY_PEPPER;
  if (!pepper || pepper.trim().length < 16) {
    throw new Error(
      "GATEWAY_KEY_PEPPER must be configured with at least 16 characters.",
    );
  }
  return pepper.trim();
}

export function generateGatewayKey(): GeneratedGatewayKey {
  const rawKey = `${GATEWAY_KEY_PREFIX}${randomBytes(RANDOM_BYTES).toString("base64url")}`;
  const keyPrefix = rawKey.slice(0, VISIBLE_PREFIX_LENGTH);

  return {
    rawKey,
    keyPrefix,
    maskedKey: maskGatewayKey(rawKey),
    keyHash: hashGatewayKey(rawKey),
  };
}

export function maskGatewayKey(rawKey: string): string {
  if (rawKey.length <= MASK_LAST_CHARS) {
    return "…";
  }
  return `${rawKey.slice(0, VISIBLE_PREFIX_LENGTH)}…${rawKey.slice(-MASK_LAST_CHARS)}`;
}

export function maskProviderKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length <= 8) {
    return "…";
  }
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}

export function hashGatewayKey(rawKey: string): string {
  return createHmac("sha256", getPepper()).update(rawKey).digest("hex");
}

export function gatewayKeysMatch(rawKey: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashGatewayKey(rawKey), "hex");
  const stored = Buffer.from(storedHash, "hex");

  if (candidate.length !== stored.length || stored.length === 0) {
    return false;
  }

  return timingSafeEqual(candidate, stored);
}

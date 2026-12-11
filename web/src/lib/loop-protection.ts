/**
 * Pure recursive-loop-protection helpers: labels, formatting, and incident
 * grouping. Fingerprinting itself runs in the gateway (HMAC-SHA256 with the
 * shared pepper); the control plane only ever sees truncated hashes.
 */

import type { UsageRange } from "@/lib/usage";

export const LOOP_ACTIONS = ["block", "cooldown"] as const;
export type LoopAction = (typeof LOOP_ACTIONS)[number];

export const LOOP_ACTION_LABELS: Record<LoopAction, string> = {
  block: "Block",
  cooldown: "Cooldown",
};

export const LOOP_ACTION_DESCRIPTIONS: Record<LoopAction, string> = {
  block: "Reject the fingerprint until the counting window expires.",
  cooldown: "Reject the fingerprint for a fixed cooldown after the threshold.",
};

export const FINGERPRINT_DIMENSIONS = [
  "api_key",
  "provider",
  "model",
  "prompt",
  "tools",
] as const;
export type FingerprintDimension = (typeof FINGERPRINT_DIMENSIONS)[number];

export const FINGERPRINT_DIMENSION_LABELS: Record<FingerprintDimension, string> = {
  api_key: "API key",
  provider: "Provider",
  model: "Model",
  prompt: "Prompt hash",
  tools: "Tool signature",
};

export const DEFAULT_FINGERPRINT_DIMENSIONS: FingerprintDimension[] = [
  "api_key",
  "provider",
  "model",
  "prompt",
];

export const LOOP_DEFAULTS = {
  enabled: false,
  windowSeconds: 60,
  repeatThreshold: 5,
  action: "block" as LoopAction,
  cooldownSeconds: 300,
  fingerprintDimensions: DEFAULT_FINGERPRINT_DIMENSIONS,
  allowlistModels: [] as string[],
};

export const LOOP_LIMITS = {
  windowSeconds: { min: 10, max: 3600 },
  repeatThreshold: { min: 2, max: 100 },
  cooldownSeconds: { min: 30, max: 86_400 },
  allowlistModelLength: { min: 1, max: 120 },
  allowlistModels: 50,
  incidents: 50,
} as const;

export type LoopConfigView = {
  enabled: boolean;
  windowSeconds: number;
  repeatThreshold: number;
  action: LoopAction;
  cooldownSeconds: number;
  fingerprintDimensions: FingerprintDimension[];
  allowlistModels: string[];
  isDefault: boolean;
  updatedAt: string | null;
};

export type LoopIncident = {
  fingerprint: string;
  action: LoopAction;
  provider: string | null;
  model: string | null;
  apiKeyId: string | null;
  repeats: number;
  firstSeen: string;
  lastSeen: string;
  windowSeconds: number;
};

export type LoopSummary = LoopConfigView & {
  range: UsageRange;
  blockedCount: number;
  incidents: LoopIncident[];
};

/** Minimal audit-event shape needed to derive incidents. */
export type LoopIncidentSource = {
  loopFingerprint: string | null;
  loopAction: string | null;
  loopRepeatCount: number | null;
  loopWindowSeconds: number | null;
  provider: string | null;
  model: string | null;
  apiKeyId: string | null;
  createdAt: string;
};

export function isLoopAction(value: string): value is LoopAction {
  return (LOOP_ACTIONS as readonly string[]).includes(value);
}

export function isFingerprintDimension(value: string): value is FingerprintDimension {
  return (FINGERPRINT_DIMENSIONS as readonly string[]).includes(value);
}

/** Human duration: `45s`, `5m`, `1h 30m`, `2d`. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.trunc(seconds));
  if (total < 60) {
    return `${total}s`;
  }

  const minutes = Math.trunc(total / 60);
  if (minutes < 60) {
    const rest = total % 60;
    return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
  }

  const hours = Math.trunc(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours < 24) {
    return restMinutes === 0 ? `${hours}h` : `${hours}h ${restMinutes}m`;
  }

  const days = Math.trunc(hours / 24);
  const restHours = hours % 24;
  return restHours === 0 ? `${days}d` : `${days}d ${restHours}h`;
}

export function formatCooldownUntil(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return `${date.toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

export function shortFingerprint(fingerprint: string): string {
  return fingerprint.length > 16 ? `${fingerprint.slice(0, 16)}…` : fingerprint;
}

/**
 * Collapse `blocked_loop` audit rows into one incident per fingerprint.
 * Newest fingerprint first; repeats use the highest observed count.
 */
export function groupLoopIncidents(
  rows: readonly LoopIncidentSource[],
  limit: number = LOOP_LIMITS.incidents,
): LoopIncident[] {
  const groups = new Map<string, LoopIncident>();

  for (const row of rows) {
    const fingerprint = row.loopFingerprint?.trim();
    if (!fingerprint) {
      continue;
    }

    const action = row.loopAction && isLoopAction(row.loopAction) ? row.loopAction : "block";
    const existing = groups.get(fingerprint);

    if (!existing) {
      groups.set(fingerprint, {
        fingerprint,
        action,
        provider: row.provider,
        model: row.model,
        apiKeyId: row.apiKeyId,
        repeats: Math.max(0, row.loopRepeatCount ?? 0),
        firstSeen: row.createdAt,
        lastSeen: row.createdAt,
        windowSeconds: Math.max(0, row.loopWindowSeconds ?? 0),
      });
      continue;
    }

    existing.repeats = Math.max(existing.repeats, row.loopRepeatCount ?? 0);
    existing.windowSeconds = Math.max(existing.windowSeconds, row.loopWindowSeconds ?? 0);
    if (row.createdAt > existing.lastSeen) {
      existing.lastSeen = row.createdAt;
      existing.action = action;
      existing.provider = row.provider ?? existing.provider;
      existing.model = row.model ?? existing.model;
    }
    if (row.createdAt < existing.firstSeen) {
      existing.firstSeen = row.createdAt;
    }
  }

  return [...groups.values()]
    .sort((a, b) => (a.lastSeen < b.lastSeen ? 1 : a.lastSeen > b.lastSeen ? -1 : 0))
    .slice(0, Math.max(0, limit));
}

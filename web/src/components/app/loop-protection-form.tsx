"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { HelpTip } from "@/components/ui/help-tip";
import { readApiError } from "@/lib/api-client";
import {
  FINGERPRINT_DIMENSIONS,
  FINGERPRINT_DIMENSION_LABELS,
  LOOP_ACTIONS,
  LOOP_ACTION_DESCRIPTIONS,
  LOOP_ACTION_LABELS,
  LOOP_LIMITS,
  type FingerprintDimension,
  type LoopAction,
} from "@/lib/loop-protection";
import { USAGE_RANGE_SHORT, type UsageRange } from "@/lib/usage";

export type LoopFormValues = {
  enabled: boolean;
  windowSeconds: number;
  repeatThreshold: number;
  action: LoopAction;
  cooldownSeconds: number;
  fingerprintDimensions: FingerprintDimension[];
  allowlistModels: string[];
  isDefault: boolean;
};

function parseAllowlist(value: string): string[] {
  const seen = new Set<string>();
  const models: string[] = [];
  for (const raw of value.split(/[\n,]+/)) {
    const trimmed = raw.trim().slice(0, LOOP_LIMITS.allowlistModelLength.max);
    if (trimmed.length === 0) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    models.push(trimmed);
    if (models.length >= LOOP_LIMITS.allowlistModels) break;
  }
  return models;
}

export function LoopProtectionForm({
  projectId,
  initial,
  range,
  canManage,
}: {
  projectId: string;
  initial: LoopFormValues;
  range: UsageRange;
  canManage: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [windowSeconds, setWindowSeconds] = useState(String(initial.windowSeconds));
  const [repeatThreshold, setRepeatThreshold] = useState(String(initial.repeatThreshold));
  const [action, setAction] = useState<LoopAction>(initial.action);
  const [cooldownSeconds, setCooldownSeconds] = useState(String(initial.cooldownSeconds));
  const [dimensions, setDimensions] = useState<Set<FingerprintDimension>>(
    () => new Set(initial.fingerprintDimensions),
  );
  const [allowlist, setAllowlist] = useState(initial.allowlistModels.join("\n"));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function toggleDimension(value: FingerprintDimension) {
    setDimensions((current) => {
      const next = new Set(current);
      if (next.has(value)) {
        if (next.size > 1) {
          next.delete(value);
        }
      } else {
        next.add(value);
      }
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setSuccess(null);

    try {
      const response = await fetch(
        `/api/projects/${projectId}/loop?range=${USAGE_RANGE_SHORT[range]}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            enabled,
            windowSeconds: Number.parseInt(windowSeconds, 10),
            repeatThreshold: Number.parseInt(repeatThreshold, 10),
            action,
            cooldownSeconds: Number.parseInt(cooldownSeconds, 10),
            fingerprintDimensions: FINGERPRINT_DIMENSIONS.filter((dimension) =>
              dimensions.has(dimension),
            ),
            allowlistModels: parseAllowlist(allowlist),
          }),
        },
      );
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readApiError(payload) ?? "Could not save loop protection.");
        return;
      }

      setSuccess(
        enabled
          ? "Loop protection saved. The gateway applies it within about 30 seconds."
          : "Loop protection saved as disabled. Requests are never loop-blocked.",
      );
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setPending(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 focus:border-cyan-500 focus:outline-none disabled:opacity-60";

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-semibold text-white">
                Recursive loop protection
              </h2>
              <HelpTip label="Recursive loop protection">
                Runs before budget, DLP, and upstream calls. Requests are
                fingerprinted over the selected dimensions; when the same
                fingerprint repeats within the window and crosses the threshold,
                the configured action blocks or cools down repeats. Loop-blocked
                requests never consume budget or provider cost.
              </HelpTip>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Fingerprints each request and blocks repeats that cross the threshold.
              The check runs before budget, DLP, and any upstream call, so blocked
              repeats cost nothing.
            </p>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              disabled={!canManage || pending}
              className="h-4 w-4 accent-cyan-500"
            />
            Enforce loop protection
          </label>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-slate-300">
              Counting window (seconds)
            </span>
            <input
              type="number"
              min={LOOP_LIMITS.windowSeconds.min}
              max={LOOP_LIMITS.windowSeconds.max}
              step={1}
              value={windowSeconds}
              onChange={(event) => setWindowSeconds(event.target.value)}
              disabled={!canManage || pending}
              className={inputClass}
            />
            <span className="mt-1 block text-[11px] text-slate-500">
              Window starts at the first repeat and resets after this many seconds.
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-300">Repeat threshold</span>
            <input
              type="number"
              min={LOOP_LIMITS.repeatThreshold.min}
              max={LOOP_LIMITS.repeatThreshold.max}
              step={1}
              value={repeatThreshold}
              onChange={(event) => setRepeatThreshold(event.target.value)}
              disabled={!canManage || pending}
              className={inputClass}
            />
            <span className="mt-1 block text-[11px] text-slate-500">
              The Nth matching request is the first one blocked (e.g. 5 blocks the 5th).
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-300">Action</span>
            <select
              value={action}
              onChange={(event) => setAction(event.target.value as LoopAction)}
              disabled={!canManage || pending}
              className={inputClass}
            >
              {LOOP_ACTIONS.map((option) => (
                <option key={option} value={option}>
                  {LOOP_ACTION_LABELS[option]}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] text-slate-500">
              {LOOP_ACTION_DESCRIPTIONS[action]}
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-300">
              Cooldown (seconds)
            </span>
            <input
              type="number"
              min={LOOP_LIMITS.cooldownSeconds.min}
              max={LOOP_LIMITS.cooldownSeconds.max}
              step={1}
              value={cooldownSeconds}
              onChange={(event) => setCooldownSeconds(event.target.value)}
              disabled={!canManage || pending || action !== "cooldown"}
              className={inputClass}
            />
            <span className="mt-1 block text-[11px] text-slate-500">
              {action === "cooldown"
                ? "Matching requests stay blocked for this long."
                : "Only used by the cooldown action."}
            </span>
          </label>
        </div>

        <div className="mt-4">
          <span className="text-xs font-medium text-slate-300">
            Fingerprint dimensions
          </span>
          <p className="text-[11px] text-slate-500">
            Requests only collide when every selected dimension matches. Prompt and
            tool signatures contribute one-way hashes, never raw content.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {FINGERPRINT_DIMENSIONS.map((dimension) => {
              const checked = dimensions.has(dimension);
              return (
                <label
                  key={dimension}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                    checked
                      ? "border-cyan-500/30 bg-cyan-500/5 text-slate-200"
                      : "border-slate-800 bg-slate-950/40 text-slate-400"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDimension(dimension)}
                    disabled={!canManage || pending}
                    className="h-3.5 w-3.5 accent-cyan-500"
                  />
                  {FINGERPRINT_DIMENSION_LABELS[dimension]}
                </label>
              );
            })}
          </div>
        </div>

        <label className="mt-4 block">
          <span className="text-xs font-medium text-slate-300">
            Allowlisted models
          </span>
          <textarea
            value={allowlist}
            onChange={(event) => setAllowlist(event.target.value)}
            disabled={!canManage || pending}
            rows={3}
            placeholder={"One model per line, e.g.\nopenai/gpt-oss-120b"}
            className={`${inputClass} font-mono text-xs`}
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            Exact model names (case-insensitive) bypass loop protection. Up to{" "}
            {LOOP_LIMITS.allowlistModels}. No request header can bypass the check.
          </span>
        </label>
      </section>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"
        >
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
          {success}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          {initial.isDefault
            ? "No config saved yet. Defaults apply: 60s window, threshold 5, block, disabled."
            : enabled
              ? "Enabled. Loop-blocked requests never consume budget or provider cost."
              : "Saved but disabled. The gateway does not fingerprint requests."}
        </p>
        {canManage ? (
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-60"
          >
            {pending ? "Saving…" : "Save loop protection"}
          </button>
        ) : (
          <p className="text-xs text-slate-500">
            Only members, admins, and owners can change loop protection.
          </p>
        )}
      </div>
    </form>
  );
}

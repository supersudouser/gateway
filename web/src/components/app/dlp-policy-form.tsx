"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { HelpTip } from "@/components/ui/help-tip";
import { readApiError } from "@/lib/api-client";
import {
  DLP_ENTITY_GROUPS,
  PROMPT_INJECTION_ENTITY,
  normalizeDlpEntities,
} from "@/lib/dlp-entities";

export type DlpPolicyView = {
  action: "redact" | "block";
  confidenceThreshold: number;
  entities: string[];
  version: number;
  isDefault: boolean;
};

type DlpPolicyFormProps = {
  projectId: string;
  initialPolicy: DlpPolicyView;
  canManage: boolean;
};

export function DlpPolicyForm({ projectId, initialPolicy, canManage }: DlpPolicyFormProps) {
  const router = useRouter();
  const [action, setAction] = useState<"redact" | "block">(initialPolicy.action);
  const [threshold, setThreshold] = useState(initialPolicy.confidenceThreshold);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(normalizeDlpEntities(initialPolicy.entities)),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function toggleEntity(entity: string) {
    if (entity === PROMPT_INJECTION_ENTITY) {
      return;
    }

    setSelected((current) => {
      const next = new Set(current);
      if (next.has(entity)) {
        next.delete(entity);
      } else {
        next.add(entity);
      }
      next.add(PROMPT_INJECTION_ENTITY);
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setSuccess(null);

    try {
      const response = await fetch(`/api/projects/${projectId}/policy`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          confidenceThreshold: threshold,
          entities: normalizeDlpEntities([...selected]),
        }),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readApiError(payload) ?? "Could not save the policy.");
        return;
      }

      setSuccess("Policy saved. New gateway requests use the updated policy.");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-1.5">
          <h2 className="text-sm font-semibold text-white">
            When sensitive data is detected
          </h2>
          <HelpTip label="Redact vs block">
            Redact replaces detected values with [REDACTED] and forwards the
            request. Block rejects the request before it reaches the provider.
            Prompt injection is always blocked regardless of this choice.
          </HelpTip>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label
            className={`cursor-pointer rounded-lg border p-4 transition ${
              action === "redact"
                ? "border-cyan-500/60 bg-cyan-500/10"
                : "border-slate-700 bg-slate-950/40"
            } ${canManage ? "" : "cursor-not-allowed opacity-70"}`}
          >
            <input
              type="radio"
              name="action"
              value="redact"
              checked={action === "redact"}
              onChange={() => setAction("redact")}
              disabled={!canManage || pending}
              className="sr-only"
            />
            <span className="block text-sm font-semibold text-white">Redact</span>
            <span className="mt-1 block text-xs text-slate-400">
              Replace detected values with [REDACTED] and continue the request.
            </span>
          </label>

          <label
            className={`cursor-pointer rounded-lg border p-4 transition ${
              action === "block"
                ? "border-red-500/60 bg-red-500/10"
                : "border-slate-700 bg-slate-950/40"
            } ${canManage ? "" : "cursor-not-allowed opacity-70"}`}
          >
            <input
              type="radio"
              name="action"
              value="block"
              checked={action === "block"}
              onChange={() => setAction("block")}
              disabled={!canManage || pending}
              className="sr-only"
            />
            <span className="block text-sm font-semibold text-white">Block</span>
            <span className="mt-1 block text-xs text-slate-400">
              Reject the request before it reaches the upstream provider.
            </span>
          </label>
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-semibold text-white">Confidence threshold</h2>
              <HelpTip label="Confidence threshold">
                Presidio reports a confidence score for each detection. Matches
                at or above this threshold trigger the chosen action. Lower values
                catch more but may flag benign text; higher values are stricter.
              </HelpTip>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Lower values catch more matches but may redact benign text.
            </p>
          </div>
          <span className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1 font-mono text-sm text-cyan-300">
            {threshold.toFixed(2)}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={threshold}
          onChange={(event) => setThreshold(Number(event.target.value))}
          disabled={!canManage || pending}
          aria-label="Confidence threshold"
          className="mt-4 w-full accent-cyan-500"
        />
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex items-center gap-1.5">
          <h2 className="text-sm font-semibold text-white">Entities to detect</h2>
          <HelpTip label="DLP entities">
            Only checked entity types are scanned for. PROMPT_INJECTION is
            locked on: prompt injection is always blocked and cannot be disabled.
          </HelpTip>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Prompt injection is always blocked and cannot be disabled.
        </p>

        <div className="mt-4 space-y-4">
          {DLP_ENTITY_GROUPS.map((group) => (
            <div key={group.id}>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {group.label}
              </h3>
              <p className="text-[11px] text-slate-500">{group.description}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {group.entities.map((entity) => {
                  const locked = entity === PROMPT_INJECTION_ENTITY;
                  const checked = locked || selected.has(entity);
                  return (
                    <label
                      key={entity}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                        checked
                          ? "border-cyan-500/30 bg-cyan-500/5 text-slate-200"
                          : "border-slate-800 bg-slate-950/40 text-slate-400"
                      } ${locked ? "cursor-not-allowed" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEntity(entity)}
                        disabled={locked || !canManage || pending}
                        className="h-3.5 w-3.5 accent-cyan-500"
                      />
                      <span className="font-mono">{entity}</span>
                      {locked ? (
                        <span className="ml-auto text-[10px] uppercase text-cyan-400">
                          always on
                        </span>
                      ) : null}
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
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
          {initialPolicy.isDefault
            ? "Using default policy until you save."
            : `Version ${initialPolicy.version}`}
        </p>
        {canManage ? (
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-60"
          >
            {pending ? "Saving…" : "Save policy"}
          </button>
        ) : (
          <p className="text-xs text-slate-500">
            Only members, admins, and owners can change the policy.
          </p>
        )}
      </div>
    </form>
  );
}

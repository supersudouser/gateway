"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { HelpTip } from "@/components/ui/help-tip";
import { readApiError } from "@/lib/api-client";
import {
  BUDGET_PERIODS,
  BUDGET_PERIOD_LABELS,
  BUDGET_PERIOD_RESETS,
  type BudgetPeriod,
} from "@/lib/budget";

const THRESHOLD_PRESETS = [50, 80, 90] as const;

export type BudgetFormValues = {
  enabled: boolean;
  period: BudgetPeriod;
  limitValue: number;
  warningThresholds: number[];
  isDefault: boolean;
};

export function BudgetForm({
  projectId,
  initial,
  canManage,
}: {
  projectId: string;
  initial: BudgetFormValues;
  canManage: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [period, setPeriod] = useState<BudgetPeriod>(initial.period);
  const [limit, setLimit] = useState(String(initial.limitValue));
  const [thresholds, setThresholds] = useState<Set<number>>(
    () => new Set(initial.warningThresholds),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function toggleThreshold(value: number) {
    setThresholds((current) => {
      const next = new Set(current);
      if (next.has(value)) {
        next.delete(value);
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

    const limitValue = Number.parseInt(limit, 10);

    try {
      const response = await fetch(`/api/projects/${projectId}/budget`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled,
          period,
          metric: "requests",
          limitValue,
          warningThresholds: [...thresholds].sort((a, b) => a - b),
        }),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readApiError(payload) ?? "Could not save the budget.");
        return;
      }

      setSuccess(
        enabled
          ? "Budget saved. The gateway applies it within about 30 seconds."
          : "Budget saved as disabled. Requests are not limited.",
      );
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-semibold text-white">Request budget</h2>
              <HelpTip label="Request budgets">
                Enforced in the gateway using Redis counters. Every admitted
                request counts toward the limit, including requests later blocked
                by DLP. Once the limit is reached, further requests return 429
                until the period resets.
              </HelpTip>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Limits how many gateway requests this project may make per period.
              Counts every admitted request, including ones later blocked by DLP.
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
            Enforce budget
          </label>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium text-slate-300">Period</span>
            <select
              value={period}
              onChange={(event) => setPeriod(event.target.value as BudgetPeriod)}
              disabled={!canManage || pending}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              {BUDGET_PERIODS.map((option) => (
                <option key={option} value={option}>
                  {BUDGET_PERIOD_LABELS[option]}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] text-slate-500">
              {BUDGET_PERIOD_RESETS[period]}
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-300">
              Request limit
            </span>
            <input
              type="number"
              min={1}
              max={10_000_000}
              step={1}
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
              disabled={!canManage || pending}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
            <span className="mt-1 block text-[11px] text-slate-500">
              Metric: requests. Token and spend budgets are not enabled yet.
            </span>
          </label>
        </div>

        <div className="mt-4">
          <span className="text-xs font-medium text-slate-300">
            Warning thresholds
          </span>
          <p className="text-[11px] text-slate-500">
            Show a warning on the dashboard when usage crosses these percentages.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {THRESHOLD_PRESETS.map((value) => {
              const checked = thresholds.has(value);
              return (
                <label
                  key={value}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                    checked
                      ? "border-cyan-500/30 bg-cyan-500/5 text-slate-200"
                      : "border-slate-800 bg-slate-950/40 text-slate-400"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleThreshold(value)}
                    disabled={!canManage || pending}
                    className="h-3.5 w-3.5 accent-cyan-500"
                  />
                  {value}%
                </label>
              );
            })}
          </div>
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
          {initial.isDefault
            ? "No budget saved yet. Defaults apply: daily, 1,000 requests, disabled."
            : enabled
              ? "Enabled. Requests are rejected once the limit is reached."
              : "Saved but disabled. The gateway does not read the counter."}
        </p>
        {canManage ? (
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-60"
          >
            {pending ? "Saving…" : "Save budget"}
          </button>
        ) : (
          <p className="text-xs text-slate-500">
            Only members, admins, and owners can change the budget.
          </p>
        )}
      </div>
    </form>
  );
}

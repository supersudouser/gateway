import Link from "next/link";

import { BUDGET_PERIOD_LABELS, formatResetAt, type BudgetSummary } from "@/lib/budget";

export function BudgetCard({
  projectId,
  budget,
}: {
  projectId: string;
  budget: BudgetSummary;
}) {
  const href = `/projects/${projectId}/budget`;
  const { usage } = budget;

  const barClass = usage.exceeded
    ? "bg-red-500"
    : usage.warningLevel !== null
      ? "bg-amber-400"
      : "bg-cyan-500";

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">Request budget</h3>
          <p className="text-[11px] text-slate-500">
            {BUDGET_PERIOD_LABELS[budget.period]} limit
          </p>
        </div>
        <Link
          href={href}
          className="text-[11px] font-medium text-cyan-300 transition hover:text-cyan-200"
        >
          Manage →
        </Link>
      </div>

      {!budget.enabled ? (
        <p className="mt-3 rounded-lg border border-dashed border-slate-800 px-3 py-3 text-[11px] text-slate-500">
          No budget enforced. The gateway does not limit requests for this project.
        </p>
      ) : (
        <>
          <p className="mt-3 text-lg font-semibold tabular-nums text-white">
            {usage.used.toLocaleString("en-US")}
            <span className="text-xs font-normal text-slate-500">
              {" "}
              / {budget.limitValue.toLocaleString("en-US")}
            </span>
            <span className="ml-2 text-xs font-normal text-slate-400">
              {usage.percentUsed}%
            </span>
          </p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full ${barClass}`}
              style={{ width: `${Math.min(usage.percentUsed, 100)}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Resets {formatResetAt(usage.resetAt)} · {usage.blocked.toLocaleString("en-US")}{" "}
            blocked
          </p>
          {usage.exceeded ? (
            <p
              role="alert"
              className="mt-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200"
            >
              Budget exhausted. New requests are rejected with 429.
            </p>
          ) : usage.warningLevel !== null ? (
            <p
              role="status"
              className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200"
            >
              {usage.warningLevel}% used.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

import {
  BUDGET_METRIC_LABELS,
  BUDGET_PERIOD_LABELS,
  formatResetAt,
  type BudgetSummary,
} from "@/lib/budget";

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

export function BudgetUsageCard({ budget }: { budget: BudgetSummary }) {
  const { usage } = budget;
  const status = !budget.enabled
    ? { label: "Disabled", className: "bg-slate-800 text-slate-300" }
    : usage.exceeded
      ? { label: "Exhausted", className: "bg-red-500/20 text-red-300" }
      : usage.warningLevel !== null
        ? { label: "Warning", className: "bg-amber-500/20 text-amber-300" }
        : { label: "Active", className: "bg-emerald-500/20 text-emerald-300" };

  const barClass =
    usage.exceeded
      ? "bg-red-500"
      : usage.warningLevel !== null
        ? "bg-amber-400"
        : "bg-cyan-500";

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Current period</h2>
          <p className="text-[11px] text-slate-500">
            {BUDGET_PERIOD_LABELS[budget.period]} · {BUDGET_METRIC_LABELS.requests}
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${status.className}`}
        >
          {status.label}
        </span>
      </div>

      <div className="mt-4">
        <div className="flex items-end justify-between gap-3">
          <p className="text-2xl font-semibold tabular-nums text-white">
            {formatNumber(usage.used)}
            <span className="text-sm font-normal text-slate-500">
              {" "}
              / {formatNumber(budget.limitValue)}
            </span>
          </p>
          <p className="text-xs tabular-nums text-slate-400">
            {usage.percentUsed}%
          </p>
        </div>
        <div
          className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={budget.limitValue}
          aria-valuenow={Math.min(usage.used, budget.limitValue)}
          aria-label="Budget usage"
        >
          <div
            className={`h-full rounded-full ${barClass}`}
            style={{ width: `${Math.min(usage.percentUsed, 100)}%` }}
          />
        </div>
      </div>

      <dl className="mt-4 space-y-2 text-xs">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Remaining</dt>
          <dd className="tabular-nums text-slate-200">
            {formatNumber(usage.remaining)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Resets</dt>
          <dd className="text-slate-200">{formatResetAt(usage.resetAt)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Forecast</dt>
          <dd className="tabular-nums text-slate-200">
            {usage.forecast === null
              ? "Not enough data yet"
              : `${formatNumber(usage.forecast)} requests`}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-slate-500">Blocked · budget</dt>
          <dd className="tabular-nums text-slate-200">
            {formatNumber(usage.blocked)}
          </dd>
        </div>
      </dl>

      {budget.enabled && usage.exceeded ? (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200"
        >
          Budget exhausted. The gateway rejects requests with{" "}
          <code className="font-mono">429</code> until the period resets.
        </p>
      ) : budget.enabled && usage.warningLevel !== null ? (
        <p
          role="status"
          className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200"
        >
          {usage.warningLevel}% of the budget used. Requests are blocked when the
          limit is reached.
        </p>
      ) : null}

      <p className="mt-3 text-[11px] text-slate-500">
        Usage is derived from audit events for this period. The gateway&apos;s Redis
        counter is authoritative for enforcement; if it is unavailable requests
        pass with an <code className="font-mono">unavailable</code> header.
      </p>
      {budget.isDefault ? (
        <p className="mt-1 text-[11px] text-slate-500">
          Defaults apply until you save a budget.
        </p>
      ) : null}
    </section>
  );
}

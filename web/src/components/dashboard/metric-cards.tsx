import type { UsageTotals } from "@/lib/usage";

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatLatency(value: number | null): string {
  return value === null ? "—" : `${formatNumber(value)} ms`;
}

function Card({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "danger" | "warning" | "success";
}) {
  const valueClass =
    tone === "danger"
      ? "text-red-300"
      : tone === "warning"
        ? "text-amber-300"
        : tone === "success"
          ? "text-emerald-300"
          : "text-white";

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
        {label}
      </p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${valueClass}`}>
        {value}
      </p>
      {hint ? <p className="mt-1 text-[11px] text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function MetricCards({ totals }: { totals: UsageTotals }) {
  const blockedHint =
    totals.blockedTotal === 0
      ? "No blocked requests"
      : `PII ${formatNumber(totals.blockedPii)} · injection ${formatNumber(
          totals.blockedPromptInjection,
        )} · DLP down ${formatNumber(totals.blockedDlpUnavailable)} · budget ${formatNumber(
          totals.blockedBudget,
        )} · loop ${formatNumber(totals.blockedLoop)}`;

  return (
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Card
        label="Total requests"
        value={formatNumber(totals.requests)}
        hint={`${totals.blockRatePct}% blocked`}
      />
      <Card
        label="Allowed"
        value={formatNumber(totals.allowed)}
        tone="success"
        hint="Forwarded without changes"
      />
      <Card
        label="Redacted"
        value={formatNumber(totals.redacted)}
        hint={`${formatNumber(totals.violations)} detection${
          totals.violations === 1 ? "" : "s"
        }`}
      />
      <Card
        label="Blocked"
        value={formatNumber(totals.blockedTotal)}
        tone="danger"
        hint={blockedHint}
      />
      <Card
        label="Blocked · budget"
        value={formatNumber(totals.blockedBudget)}
        tone={totals.blockedBudget > 0 ? "warning" : "default"}
        hint="Requests rejected by the project budget"
      />
      <Card
        label="Blocked · loop"
        value={formatNumber(totals.blockedLoop)}
        tone={totals.blockedLoop > 0 ? "warning" : "default"}
        hint="Repeats stopped by loop protection"
      />
      <Card
        label="Errors"
        value={formatNumber(totals.errors)}
        tone="warning"
        hint="Upstream or gateway failures"
      />
      <Card
        label="Avg latency"
        value={formatLatency(totals.avgLatencyMs)}
        hint={`DLP ${formatLatency(totals.avgDlpLatencyMs)} · upstream ${formatLatency(
          totals.avgUpstreamLatencyMs,
        )}`}
      />
    </section>
  );
}

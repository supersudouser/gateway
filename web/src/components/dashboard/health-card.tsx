import type { HealthCheck, HealthSnapshot, HealthState } from "@/lib/health";

const STATE_STYLES: Record<HealthState, { dot: string; label: string; text: string }> = {
  healthy: {
    dot: "bg-emerald-400",
    label: "Healthy",
    text: "text-emerald-300",
  },
  degraded: {
    dot: "bg-amber-400",
    label: "Degraded",
    text: "text-amber-300",
  },
  unreachable: {
    dot: "bg-red-400",
    label: "Unreachable",
    text: "text-red-300",
  },
  not_configured: {
    dot: "bg-slate-600",
    label: "Not configured",
    text: "text-slate-400",
  },
};

function CheckRow({ check }: { check: HealthCheck }) {
  const style = STATE_STYLES[check.state];

  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-800/70 py-2 last:border-b-0">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm text-slate-200">
          <span className={`h-2 w-2 rounded-full ${style.dot}`} />
          {check.label}
        </p>
        <p className="mt-0.5 truncate text-[11px] text-slate-500">
          {check.state === "not_configured"
            ? "Set the health URL to enable this check."
            : check.detail ?? (check.presidioCheck
                ? `Presidio: ${check.presidioCheck}`
                : "Reported by the service.")}
        </p>
      </div>
      <span className={`shrink-0 text-xs font-medium ${style.text}`}>
        {style.label}
      </span>
    </div>
  );
}

export function HealthCard({ snapshot }: { snapshot: HealthSnapshot }) {
  const anyConfigured = snapshot.checks.some(
    (check) => check.state !== "not_configured",
  );

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <h3 className="text-sm font-semibold text-white">Service health</h3>
      <p className="text-[11px] text-slate-500">
        Server-side probe. Never blocks the dashboard.
      </p>

      <div className="mt-2">
        {snapshot.checks.map((check) => (
          <CheckRow key={check.id} check={check} />
        ))}
      </div>

      {snapshot.presidioDown ? (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200"
        >
          DLP protection is unavailable. The gateway fails closed, so requests will be
          blocked until Presidio recovers.
        </p>
      ) : null}

      {!anyConfigured ? (
        <p className="mt-3 text-[11px] text-slate-500">
          Configure <code className="text-slate-400">GATEWAY_HEALTH_URL</code> and{" "}
          <code className="text-slate-400">PRESIDIO_HEALTH_URL</code> to show live status.
        </p>
      ) : null}
    </section>
  );
}

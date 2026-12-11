export default function AuditLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <div className="h-20 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      <div className="h-40 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      <span className="sr-only">Loading audit events…</span>
    </div>
  );
}

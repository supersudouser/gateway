export default function ProjectBudgetLoading() {
  return (
    <div
      className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="h-80 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      <div className="h-80 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      <span className="sr-only">Loading budget…</span>
    </div>
  );
}

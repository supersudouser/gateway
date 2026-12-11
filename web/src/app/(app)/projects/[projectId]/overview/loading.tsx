export default function ProjectOverviewLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <div className="h-10 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="h-24 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60"
              />
            ))}
          </div>
          <div className="h-56 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
        </div>
        <div className="space-y-4">
          <div className="h-44 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
          <div className="h-40 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
        </div>
      </div>
      <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      <span className="sr-only">Loading project overview…</span>
    </div>
  );
}

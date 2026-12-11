export default function ProjectLoopLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <div className="h-9 w-full animate-pulse rounded-lg border border-slate-800 bg-slate-900/60" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="h-96 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
        <div className="h-96 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
      </div>
      <span className="sr-only">Loading loop protection…</span>
    </div>
  );
}

"use client";

export default function ProjectOverviewError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6">
      <h2 className="text-sm font-semibold text-red-200">
        Could not load the dashboard
      </h2>
      <p className="mt-1 text-xs text-red-200/80">
        Usage aggregation failed. Try again; if it persists, check the control-plane
        database.
      </p>
      {error.digest ? (
        <p className="mt-2 font-mono text-[11px] text-red-300/70">
          digest: {error.digest}
        </p>
      ) : null}
      <button
        type="button"
        onClick={reset}
        className="mt-3 rounded-lg bg-red-400 px-4 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-red-300"
      >
        Retry
      </button>
    </div>
  );
}

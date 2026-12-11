import Link from "next/link";

import {
  LOOP_ACTION_LABELS,
  formatDuration,
  type LoopSummary,
} from "@/lib/loop-protection";

export function LoopCard({
  projectId,
  loop,
}: {
  projectId: string;
  loop: LoopSummary;
}) {
  const href = `/projects/${projectId}/loop`;

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">Loop protection</h3>
          <p className="text-[11px] text-slate-500">
            {loop.enabled
              ? `${LOOP_ACTION_LABELS[loop.action]} after ${loop.repeatThreshold} repeats`
              : "Not enforced"}
          </p>
        </div>
        <Link
          href={href}
          className="text-[11px] font-medium text-cyan-300 transition hover:text-cyan-200"
        >
          Manage →
        </Link>
      </div>

      {!loop.enabled ? (
        <p className="mt-3 rounded-lg border border-dashed border-slate-800 px-3 py-3 text-[11px] text-slate-500">
          No loop protection. Repeated identical requests are forwarded normally.
        </p>
      ) : (
        <>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500">Window</dt>
              <dd className="tabular-nums text-slate-200">
                {formatDuration(loop.windowSeconds)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500">Blocked in range</dt>
              <dd className="tabular-nums text-slate-200">
                {loop.blockedCount.toLocaleString("en-US")}
              </dd>
            </div>
          </dl>
          {loop.blockedCount > 0 ? (
            <p
              role="status"
              className="mt-2 rounded-lg border border-fuchsia-500/30 bg-fuchsia-500/10 px-2.5 py-1.5 text-[11px] text-fuchsia-200"
            >
              {loop.blockedCount.toLocaleString("en-US")} repeated request
              {loop.blockedCount === 1 ? "" : "s"} stopped before budget and upstream.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

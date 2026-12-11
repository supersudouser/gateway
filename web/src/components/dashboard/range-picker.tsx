import Link from "next/link";

import {
  USAGE_RANGES,
  USAGE_RANGE_LABELS,
  USAGE_RANGE_SHORT,
  type UsageRange,
} from "@/lib/usage";

export function RangePicker({
  projectId,
  active,
  error,
  basePath,
}: {
  projectId: string;
  active: UsageRange;
  error: string | null;
  basePath?: string;
}) {
  const hrefBase = basePath ?? `/projects/${projectId}/overview`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="text-sm font-semibold text-white">Usage & security outcomes</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Aggregated from metadata-only audit events.
        </p>
      </div>

      <div className="flex flex-col items-end gap-1">
        <nav
          aria-label="Dashboard time range"
          className="flex gap-1 rounded-lg border border-slate-800 bg-slate-900/60 p-1"
        >
          {USAGE_RANGES.map((range) => {
            const isActive = range === active;
            return (
              <Link
                key={range}
                href={`${hrefBase}?range=${range}`}
                aria-current={isActive ? "page" : undefined}
                title={USAGE_RANGE_LABELS[range]}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                  isActive
                    ? "bg-cyan-500 text-slate-950"
                    : "text-slate-400 hover:text-slate-100"
                }`}
              >
                {USAGE_RANGE_SHORT[range]}
              </Link>
            );
          })}
        </nav>
        {error ? (
          <p role="alert" className="text-[11px] text-amber-300">
            {error} Showing the last 7 days.
          </p>
        ) : null}
      </div>
    </div>
  );
}

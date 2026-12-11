import {
  formatBucketLabel,
  formatBucketRange,
  type UsageBreakdownRow,
  type UsageBucketSize,
  type UsagePoint,
} from "@/lib/usage";

const SERIES_COLORS = {
  allowed: "bg-emerald-500",
  redacted: "bg-cyan-500",
  blocked: "bg-red-500",
  error: "bg-slate-500",
} as const;

const SERIES_LEGEND = [
  { key: "allowed", label: "Allowed", className: SERIES_COLORS.allowed },
  { key: "redacted", label: "Redacted", className: SERIES_COLORS.redacted },
  { key: "blocked", label: "Blocked", className: SERIES_COLORS.blocked },
  { key: "error", label: "Error", className: SERIES_COLORS.error },
] as const;

function barTitle(point: UsagePoint, bucketSize: UsageBucketSize): string {
  return [
    formatBucketRange(point.bucket, bucketSize),
    `${point.total} request${point.total === 1 ? "" : "s"}`,
    `allowed ${point.allowed}`,
    `redacted ${point.redacted}`,
    `blocked ${point.blocked}`,
    `error ${point.error}`,
  ].join(" · ");
}

export function UsageTrendChart({
  series,
  bucketSize,
  rangeLabel,
}: {
  series: UsagePoint[];
  bucketSize: UsageBucketSize;
  rangeLabel: string;
}) {
  const max = series.reduce((peak, point) => Math.max(peak, point.total), 0);
  const middle = series[Math.floor(series.length / 2)];
  const first = series[0];
  const last = series[series.length - 1];

  return (
    <figure className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">Requests over time</h3>
          <p className="text-[11px] text-slate-500">{rangeLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          {SERIES_LEGEND.map((entry) => (
            <span key={entry.key} className="inline-flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-sm ${entry.className}`} />
              {entry.label}
            </span>
          ))}
        </div>
      </figcaption>

      {max === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-slate-800 px-4 py-8 text-center text-xs text-slate-500">
          No requests in this window.
        </p>
      ) : (
        <>
          <div
            className="mt-4 flex h-36 items-end gap-[2px]"
            role="img"
            aria-label={`Requests over time for ${rangeLabel}. ${series.length} buckets, peak ${max} requests.`}
          >
            {series.map((point) => {
              const heightPct =
                point.total === 0
                  ? 0
                  : Math.max((point.total / max) * 100, 4);

              return (
                <div
                  key={point.bucket}
                  className="flex h-full flex-1 flex-col justify-end"
                  title={barTitle(point, bucketSize)}
                >
                  {heightPct === 0 ? (
                    <div className="h-[2px] w-full rounded-sm bg-slate-800" />
                  ) : (
                    <div
                      className="flex w-full flex-col-reverse overflow-hidden rounded-sm bg-slate-800/40"
                      style={{ height: `${heightPct}%` }}
                    >
                      {(["allowed", "redacted", "blocked", "error"] as const).map(
                        (key) => {
                          const count = point[key];
                          if (count === 0) {
                            return null;
                          }
                          return (
                            <div
                              key={key}
                              className={`w-full ${SERIES_COLORS[key]}`}
                              style={{ height: `${(count / point.total) * 100}%` }}
                            />
                          );
                        },
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-1 flex justify-between text-[10px] text-slate-500">
            <span>{first ? formatBucketLabel(first.bucket, bucketSize) : ""}</span>
            <span>
              {middle && middle !== first && middle !== last
                ? formatBucketLabel(middle.bucket, bucketSize)
                : ""}
            </span>
            <span>{last ? formatBucketLabel(last.bucket, bucketSize) : ""}</span>
          </div>
        </>
      )}
    </figure>
  );
}

export function BreakdownPanel({
  title,
  description,
  rows,
  emptyLabel,
}: {
  title: string;
  description: string;
  rows: UsageBreakdownRow[];
  emptyLabel: string;
}) {
  const max = rows[0]?.count ?? 0;

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      <p className="text-[11px] text-slate-500">{description}</p>

      {rows.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-slate-800 px-3 py-6 text-center text-xs text-slate-500">
          {emptyLabel}
        </p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {rows.map((row) => (
            <li key={row.label}>
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="truncate font-mono text-slate-300">{row.label}</span>
                <span className="shrink-0 tabular-nums text-slate-400">
                  {row.count.toLocaleString("en-US")}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-cyan-500/70"
                  style={{
                    width: `${max > 0 ? Math.max((row.count / max) * 100, 4) : 0}%`,
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

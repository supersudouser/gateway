import Link from "next/link";

import type { AuditEventView } from "@/lib/audit";
import {
  AUDIT_OUTCOME_BADGE_CLASSES,
  AUDIT_OUTCOME_LABELS,
} from "@/lib/audit-outcomes";

function formatTimestamp(iso: string): string {
  return `${iso.replace("T", " ").slice(0, 19)} UTC`;
}

function formatLatency(value: number | null): string {
  return value === null ? "—" : `${value} ms`;
}

export function RecentEventsTable({
  projectId,
  events,
}: {
  projectId: string;
  events: AuditEventView[];
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Recent events</h3>
          <p className="text-[11px] text-slate-500">
            Latest metadata-only requests in this window.
          </p>
        </div>
        <Link
          href={`/projects/${projectId}/audit`}
          className="rounded-md border border-slate-700 px-3 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
        >
          Open audit log
        </Link>
      </div>

      {events.length === 0 ? (
        <p className="px-4 py-10 text-center text-xs text-slate-500">
          No recent events for this project.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Time</th>
                <th className="px-4 py-2 font-medium">Request</th>
                <th className="px-4 py-2 font-medium">Outcome</th>
                <th className="px-4 py-2 font-medium">Detections</th>
                <th className="px-4 py-2 font-medium">Latency</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 text-right font-medium">Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {events.map((event) => (
                <tr key={event.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-400">
                    {formatTimestamp(event.createdAt)}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-300">
                    {event.requestId}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${AUDIT_OUTCOME_BADGE_CLASSES[event.outcome]}`}
                    >
                      {AUDIT_OUTCOME_LABELS[event.outcome]}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-300">
                    {event.violationCount === 0 ? (
                      <span className="text-slate-500">None</span>
                    ) : (
                      <span className="flex flex-wrap gap-1">
                        {event.entityTypes.slice(0, 2).map((entity) => (
                          <span
                            key={entity}
                            className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                          >
                            {entity}
                          </span>
                        ))}
                        {event.entityTypes.length > 2 ? (
                          <span className="px-1 text-[10px] text-slate-500">
                            +{event.entityTypes.length - 2}
                          </span>
                        ) : null}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-300">
                    {formatLatency(event.latencyMs)}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-300">
                    {event.statusCode}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Link
                      href={`/projects/${projectId}/audit?requestId=${encodeURIComponent(
                        event.requestId,
                      )}`}
                      className="text-xs font-medium text-cyan-300 transition hover:text-cyan-200"
                    >
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

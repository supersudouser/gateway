"use client";

import { useEffect, useState } from "react";

import type { AuditEventView } from "@/lib/audit";
import {
  AUDIT_OUTCOME_BADGE_CLASSES,
  AUDIT_OUTCOME_LABELS,
} from "@/lib/audit-outcomes";
import { formatCooldownUntil, formatDuration } from "@/lib/loop-protection";

function formatTimestamp(iso: string): string {
  return `${iso.replace("T", " ").slice(0, 19)} UTC`;
}

function formatLatency(value: number | null): string {
  return value === null ? "—" : `${value} ms`;
}

function OutcomeBadge({ outcome }: { outcome: AuditEventView["outcome"] }) {
  return (
    <span
      className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium ${AUDIT_OUTCOME_BADGE_CLASSES[outcome]}`}
    >
      {AUDIT_OUTCOME_LABELS[outcome]}
    </span>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-800/70 py-2">
      <dt className="shrink-0 text-xs text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-right font-mono text-xs text-slate-200">
        {value}
      </dd>
    </div>
  );
}

export function AuditTable({ events }: { events: AuditEventView[] }) {
  const [selected, setSelected] = useState<AuditEventView | null>(null);

  useEffect(() => {
    if (!selected) {
      return;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelected(null);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected]);

  return (
    <>
      <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Time</th>
                <th className="px-4 py-2 font-medium">Request</th>
                <th className="px-4 py-2 font-medium">Key</th>
                <th className="px-4 py-2 font-medium">Provider / model</th>
                <th className="px-4 py-2 font-medium">Outcome</th>
                <th className="px-4 py-2 font-medium">Detections</th>
                <th className="px-4 py-2 font-medium">Latency</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 text-right font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {events.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-500">
                    No audit events match these filters.
                  </td>
                </tr>
              ) : (
                events.map((event) => (
                  <tr key={event.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-400">
                      {formatTimestamp(event.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-300">
                      {event.requestId}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-400">
                      {event.apiKeyMasked ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      <span className="block">{event.provider ?? "—"}</span>
                      <span className="block truncate text-slate-500">{event.model ?? "—"}</span>
                    </td>
                    <td className="px-4 py-3">
                      <OutcomeBadge outcome={event.outcome} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      {event.violationCount > 0 ? (
                        <div className="space-y-1">
                          <span className="block">
                            {event.violationCount} violation
                            {event.violationCount === 1 ? "" : "s"}
                          </span>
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
                        </div>
                      ) : (
                        <span className="text-slate-500">None</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-300">
                      <span className="block">{formatLatency(event.latencyMs)}</span>
                      <span className="block text-[10px] text-slate-500">
                        dlp {formatLatency(event.dlpLatencyMs)} · up{" "}
                        {formatLatency(event.upstreamLatencyMs)}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-300">
                      {event.statusCode}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(event)}
                        className="rounded-md border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selected ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Close audit event details"
            onClick={() => setSelected(null)}
            className="absolute inset-0 cursor-default bg-slate-950/70"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Audit event details"
            className="relative flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-slate-800 bg-slate-900 shadow-2xl"
          >
            <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-5 py-4 backdrop-blur">
              <div>
                <h2 className="text-sm font-semibold text-white">Audit event</h2>
                <p className="mt-0.5 font-mono text-[11px] text-slate-500">{selected.requestId}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="px-5 py-4">
              <div className="mb-4">
                <OutcomeBadge outcome={selected.outcome} />
              </div>

              <dl>
                <DetailRow label="Time" value={formatTimestamp(selected.createdAt)} />
                <DetailRow label="Status code" value={String(selected.statusCode)} />
                <DetailRow label="Provider" value={selected.provider ?? "—"} />
                <DetailRow label="Model" value={selected.model ?? "—"} />
                <DetailRow label="API key" value={selected.apiKeyMasked ?? "—"} />
                <DetailRow label="API key id" value={selected.apiKeyId ?? "—"} />
                <DetailRow label="PII detected" value={selected.piiDetected ? "Yes" : "No"} />
                <DetailRow label="DLP action" value={selected.dlpAction ?? "—"} />
                <DetailRow label="Violations" value={String(selected.violationCount)} />
                <DetailRow
                  label="Total latency"
                  value={formatLatency(selected.latencyMs)}
                />
                <DetailRow label="DLP latency" value={formatLatency(selected.dlpLatencyMs)} />
                <DetailRow
                  label="Upstream latency"
                  value={formatLatency(selected.upstreamLatencyMs)}
                />
                <DetailRow label="Error code" value={selected.errorCode ?? "—"} />
                {selected.budgetPeriod ? (
                  <>
                    <DetailRow label="Budget period" value={selected.budgetPeriod} />
                    <DetailRow
                      label="Budget limit"
                      value={selected.budgetLimit?.toLocaleString("en-US") ?? "—"}
                    />
                    <DetailRow
                      label="Budget used"
                      value={selected.budgetUsed?.toLocaleString("en-US") ?? "—"}
                    />
                  </>
                ) : null}
                {selected.loopFingerprint ? (
                  <>
                    <DetailRow label="Loop fingerprint" value={selected.loopFingerprint} />
                    <DetailRow label="Loop action" value={selected.loopAction ?? "—"} />
                    <DetailRow
                      label="Loop repeats"
                      value={selected.loopRepeatCount?.toLocaleString("en-US") ?? "—"}
                    />
                    <DetailRow
                      label="Loop window"
                      value={
                        selected.loopWindowSeconds
                          ? formatDuration(selected.loopWindowSeconds)
                          : "—"
                      }
                    />
                    <DetailRow
                      label="Cooldown until"
                      value={formatCooldownUntil(selected.loopCooldownUntil)}
                    />
                  </>
                ) : null}
              </dl>

              <div className="mt-5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Entity types
                </h3>
                {selected.entityTypes.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No entities detected.</p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selected.entityTypes.map((entity) => (
                      <span
                        key={entity}
                        className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300"
                      >
                        {entity}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <p className="mt-6 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-[11px] text-slate-500">
                Metadata only. Raw prompts, responses, and PII values are never stored or shown.
              </p>
            </div>
          </aside>
        </div>
      ) : null}
    </>
  );
}

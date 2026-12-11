import {
  LOOP_ACTION_LABELS,
  formatDuration,
  shortFingerprint,
  type LoopSummary,
} from "@/lib/loop-protection";
import { USAGE_RANGE_LABELS } from "@/lib/usage";

function formatTimestamp(iso: string): string {
  return `${iso.replace("T", " ").slice(0, 16)} UTC`;
}

export function LoopIncidentsCard({ loop }: { loop: LoopSummary }) {
  const status = !loop.enabled
    ? { label: "Off", className: "bg-slate-800 text-slate-300" }
    : loop.blockedCount > 0
      ? { label: "Blocking", className: "bg-fuchsia-500/20 text-fuchsia-300" }
      : { label: "Active", className: "bg-emerald-500/20 text-emerald-300" };

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Loop incidents</h2>
          <p className="text-[11px] text-slate-500">
            {USAGE_RANGE_LABELS[loop.range]} · grouped by fingerprint
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${status.className}`}
        >
          {status.label}
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
        <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
          <dt className="text-slate-500">Threshold</dt>
          <dd className="mt-0.5 tabular-nums text-slate-200">
            {loop.repeatThreshold} repeats
          </dd>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
          <dt className="text-slate-500">Window</dt>
          <dd className="mt-0.5 tabular-nums text-slate-200">
            {formatDuration(loop.windowSeconds)}
          </dd>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
          <dt className="text-slate-500">Action</dt>
          <dd className="mt-0.5 text-slate-200">{LOOP_ACTION_LABELS[loop.action]}</dd>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
          <dt className="text-slate-500">Blocked</dt>
          <dd className="mt-0.5 tabular-nums text-slate-200">
            {loop.blockedCount.toLocaleString("en-US")}
          </dd>
        </div>
      </dl>

      {loop.incidents.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-slate-800 px-3 py-6 text-center text-xs text-slate-500">
          {loop.enabled
            ? "No loops detected in this range."
            : "Loop protection is off. Enable it to fingerprint requests."}
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Fingerprint</th>
                <th className="py-1.5 pr-3 font-medium">Action</th>
                <th className="py-1.5 pr-3 font-medium">Provider / model</th>
                <th className="py-1.5 pr-3 font-medium">Repeats</th>
                <th className="py-1.5 font-medium">Last seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {loop.incidents.map((incident) => (
                <tr key={incident.fingerprint} className="align-top">
                  <td
                    className="py-2 pr-3 font-mono text-slate-300"
                    title={incident.fingerprint}
                  >
                    {shortFingerprint(incident.fingerprint)}
                  </td>
                  <td className="py-2 pr-3 text-slate-300">
                    {LOOP_ACTION_LABELS[incident.action]}
                  </td>
                  <td className="py-2 pr-3 text-slate-300">
                    <span className="block">{incident.provider ?? "—"}</span>
                    <span className="block text-slate-500">{incident.model ?? "—"}</span>
                  </td>
                  <td className="py-2 pr-3 tabular-nums text-slate-200">
                    {incident.repeats.toLocaleString("en-US")}
                  </td>
                  <td className="whitespace-nowrap py-2 text-slate-400">
                    <span className="block">{formatTimestamp(incident.lastSeen)}</span>
                    <span className="block text-[10px] text-slate-500">
                      first {formatTimestamp(incident.firstSeen)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-3 text-[11px] text-slate-500">
        Incidents are derived from <code className="font-mono">blocked_loop</code> audit
        events. Fingerprints are one-way HMAC hashes; prompts and tool payloads are
        never stored.
      </p>
    </section>
  );
}

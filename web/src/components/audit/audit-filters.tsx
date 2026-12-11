"use client";

import { useRouter } from "next/navigation";
import { useTransition, useState, type FormEvent } from "react";

import {
  AUDIT_OUTCOMES,
  AUDIT_OUTCOME_LABELS,
} from "@/lib/audit-outcomes";
import {
  auditFilterParams,
  buildAuditExportHref,
  type AuditFilters,
} from "@/lib/audit-query";
import { DLP_ENTITY_IDS } from "@/lib/dlp-entities";
import { PROVIDERS } from "@/lib/providers";

type Draft = {
  from: string;
  to: string;
  outcome: string;
  provider: string;
  model: string;
  requestId: string;
  entityType: string;
  statusCode: string;
};

function toDraft(filters: AuditFilters): Draft {
  return {
    from: filters.from ?? "",
    to: filters.to ?? "",
    outcome: filters.outcome ?? "",
    provider: filters.provider ?? "",
    model: filters.model ?? "",
    requestId: filters.requestId ?? "",
    entityType: filters.entityType ?? "",
    statusCode: filters.statusCode ? String(filters.statusCode) : "",
  };
}

type AuditFiltersProps = {
  projectId: string;
  initialFilters: AuditFilters;
  error: string | null;
};

export function AuditFilters({ projectId, initialFilters, error }: AuditFiltersProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [draft, setDraft] = useState<Draft>(() => toDraft(initialFilters));

  function setField<K extends keyof Draft>(field: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const params = new URLSearchParams();
    const trimmed = {
      from: draft.from.trim(),
      to: draft.to.trim(),
      outcome: draft.outcome.trim(),
      provider: draft.provider.trim(),
      model: draft.model.trim(),
      requestId: draft.requestId.trim(),
      entityType: draft.entityType.trim(),
      statusCode: draft.statusCode.trim(),
    };

    if (trimmed.from) params.set("from", trimmed.from);
    if (trimmed.to) params.set("to", trimmed.to);
    if (trimmed.outcome) params.set("outcome", trimmed.outcome);
    if (trimmed.provider) params.set("provider", trimmed.provider);
    if (trimmed.model) params.set("model", trimmed.model);
    if (trimmed.requestId) params.set("requestId", trimmed.requestId);
    if (trimmed.entityType) params.set("entityType", trimmed.entityType);
    if (trimmed.statusCode) params.set("statusCode", trimmed.statusCode);

    const query = params.toString();
    startTransition(() => {
      router.push(query ? `/projects/${projectId}/audit?${query}` : `/projects/${projectId}/audit`);
    });
  }

  function handleReset() {
    startTransition(() => {
      router.push(`/projects/${projectId}/audit`);
    });
  }

  const appliedQuery = auditFilterParams(initialFilters);
  const exportSuffix = appliedQuery.toString();
  const csvHref = buildAuditExportHref(projectId, initialFilters, "csv");
  const jsonHref = buildAuditExportHref(projectId, initialFilters, "json");

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-white">Filters</h2>
        <div className="flex items-center gap-2 text-xs">
          <a
            href={csvHref}
            className="rounded-md bg-cyan-500 px-3 py-1.5 font-semibold text-slate-950 transition hover:bg-cyan-400"
          >
            Export CSV
          </a>
          <a
            href={jsonHref}
            className="rounded-md border border-slate-700 px-3 py-1.5 font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
          >
            JSON
          </a>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          {error} Showing unfiltered results.
        </p>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-xs font-medium text-slate-400">
            From
            <input
              type="date"
              value={draft.from}
              onChange={(event) => setField("from", event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
            />
          </label>

          <label className="block text-xs font-medium text-slate-400">
            To
            <input
              type="date"
              value={draft.to}
              onChange={(event) => setField("to", event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
            />
          </label>

          <label className="block text-xs font-medium text-slate-400">
            Outcome
            <select
              value={draft.outcome}
              onChange={(event) => setField("outcome", event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
            >
              <option value="">All outcomes</option>
              {AUDIT_OUTCOMES.map((outcome) => (
                <option key={outcome} value={outcome}>
                  {AUDIT_OUTCOME_LABELS[outcome]}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-400">
            Provider
            <select
              value={draft.provider}
              onChange={(event) => setField("provider", event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
            >
              <option value="">All providers</option>
              {PROVIDERS.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-400">
            Model
            <input
              value={draft.model}
              onChange={(event) => setField("model", event.target.value)}
              maxLength={120}
              placeholder="gpt-4.1-mini"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
            />
          </label>

          <label className="block text-xs font-medium text-slate-400">
            Request ID
            <input
              value={draft.requestId}
              onChange={(event) => setField("requestId", event.target.value)}
              maxLength={128}
              placeholder="req_..."
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
            />
          </label>

          <label className="block text-xs font-medium text-slate-400">
            Entity type
            <select
              value={draft.entityType}
              onChange={(event) => setField("entityType", event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
            >
              <option value="">All entities</option>
              {DLP_ENTITY_IDS.map((entity) => (
                <option key={entity} value={entity}>
                  {entity}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-400">
            Status code
            <input
              type="number"
              min={100}
              max={599}
              value={draft.statusCode}
              onChange={(event) => setField("statusCode", event.target.value)}
              placeholder="400"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/20"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={isPending}
            className="rounded-lg bg-slate-100 px-4 py-1.5 text-sm font-semibold text-slate-950 transition hover:bg-white disabled:opacity-60"
          >
            {isPending ? "Applying…" : "Apply filters"}
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={isPending}
            className="rounded-lg border border-slate-700 px-4 py-1.5 text-sm font-medium text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-60"
          >
            Reset
          </button>
          {exportSuffix ? (
            <span className="text-[11px] text-slate-500">Exports use the applied filters.</span>
          ) : null}
        </div>
      </form>
    </section>
  );
}

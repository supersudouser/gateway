import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AuditFilters } from "@/components/audit/audit-filters";
import { AuditTable } from "@/components/audit/audit-table";
import { HelpTip } from "@/components/ui/help-tip";
import {
  auditFilterParams,
  parseAuditFilters,
  searchParamsToURLSearchParams,
} from "@/lib/audit-query";
import { listAuditEventsForUser } from "@/lib/services/audit-events";
import { getProjectContextForUser } from "@/lib/services/project-access";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Audit log" };

export default async function ProjectAuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  const context = await getProjectContextForUser(user.id, projectId);

  if (!context) {
    notFound();
  }

  const search = searchParamsToURLSearchParams(sp);
  const { filters, error } = parseAuditFilters(search);
  const result = await listAuditEventsForUser(user.id, projectId, filters);

  const firstRow = result.total === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const lastRow = Math.min(result.page * result.pageSize, result.total);

  function pageHref(page: number): string {
    const next = auditFilterParams(filters, { includePaging: true });
    next.set("page", String(page));
    return `/projects/${projectId}/audit?${next.toString()}`;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
        <div className="flex items-center gap-1.5">
          <h2 className="text-sm font-semibold text-white">Request audit log</h2>
          <HelpTip label="Audit events">
            One event is recorded per gateway request with outcome, status,
            provider, model, detections, entity types, and latencies. Prompts,
            responses, and PII values are never stored.
          </HelpTip>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Metadata-only record of gateway requests: outcomes, detections, latency, and status.
          Raw prompts, responses, and PII values are never stored.
        </p>
      </div>

      <AuditFilters
        key={search.toString()}
        projectId={projectId}
        initialFilters={filters}
        error={error}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          {result.total === 0
            ? "No events"
            : `Showing ${firstRow}–${lastRow} of ${result.total} event${result.total === 1 ? "" : "s"}`}
        </span>
        <span>Page {result.page}</span>
      </div>

      <AuditTable events={result.events} />

      {result.page > 1 || result.hasMore ? (
        <nav className="flex items-center justify-between gap-3">
          {result.page > 1 ? (
            <Link
              href={pageHref(result.page - 1)}
              className="rounded-lg border border-slate-700 px-4 py-1.5 text-sm font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          {result.hasMore ? (
            <Link
              href={pageHref(result.page + 1)}
              className="rounded-lg border border-slate-700 px-4 py-1.5 text-sm font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              Next →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}

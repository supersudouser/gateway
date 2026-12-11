import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BudgetCard } from "@/components/dashboard/budget-card";
import { HealthCard } from "@/components/dashboard/health-card";
import { LoopCard } from "@/components/dashboard/loop-card";
import { MetricCards } from "@/components/dashboard/metric-cards";
import { BreakdownPanel, UsageTrendChart } from "@/components/dashboard/outcome-chart";
import { RangePicker } from "@/components/dashboard/range-picker";
import { RecentEventsTable } from "@/components/dashboard/recent-events-table";
import { SetupEmptyState } from "@/components/dashboard/setup-empty-state";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { getHealthSnapshot } from "@/lib/health";
import { getProjectLoopForUser } from "@/lib/services/loop-protection";
import { getProjectUsage } from "@/lib/services/usage";
import { requireUser } from "@/lib/session";
import { USAGE_RANGE_LABELS, parseUsageRange, type UsageSummary } from "@/lib/usage";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Project overview" };

function windowLabel(usage: UsageSummary): string {
  const from = usage.window.from.replace("T", " ").slice(0, 16);
  const to = usage.window.to.replace("T", " ").slice(0, 16);
  const bucketLabel = usage.window.bucket === "hour" ? "hourly" : "daily";
  return `${from} → ${to} UTC · ${bucketLabel} buckets`;
}

export default async function ProjectOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId } = await params;
  const query = await searchParams;
  const rawRange = Array.isArray(query.range) ? query.range[0] : query.range;
  const { range, error } = parseUsageRange(
    typeof rawRange === "string" ? rawRange : undefined,
  );

  const user = await requireUser();

  let usage: UsageSummary;
  try {
    usage = await getProjectUsage(user.id, projectId, range);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) {
      notFound();
    }
    throw error;
  }

  const loop = await getProjectLoopForUser(user.id, projectId, range);

  const health = await getHealthSnapshot();
  const hasTraffic = usage.totals.requests > 0;

  return (
    <div className="space-y-4">
      <RangePicker projectId={projectId} active={range} error={error} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          {hasTraffic ? (
            <>
              <MetricCards totals={usage.totals} />
              <UsageTrendChart
                series={usage.series}
                bucketSize={usage.window.bucket}
                rangeLabel={`${USAGE_RANGE_LABELS[range]} · ${windowLabel(usage)}`}
              />
            </>
          ) : (
            <SetupEmptyState projectId={projectId} setup={usage.setup} />
          )}
        </div>

        <div className="space-y-4">
          <HealthCard snapshot={health} />

          <BudgetCard projectId={projectId} budget={usage.budget} />

          <LoopCard projectId={projectId} loop={loop} />

          <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h3 className="text-sm font-semibold text-white">This window</h3>
            <dl className="mt-2 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Requests</dt>
                <dd className="tabular-nums text-slate-200">
                  {usage.totals.requests.toLocaleString("en-US")}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Block rate</dt>
                <dd className="tabular-nums text-slate-200">
                  {usage.totals.blockRatePct}%
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Detections</dt>
                <dd className="tabular-nums text-slate-200">
                  {usage.totals.violations.toLocaleString("en-US")}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Active keys</dt>
                <dd className="tabular-nums text-slate-200">{usage.setup.activeKeys}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-slate-500">Active providers</dt>
                <dd className="tabular-nums text-slate-200">
                  {usage.setup.activeProviders}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] text-slate-500">
              Metadata only. No prompts, responses, or PII values.
            </p>
          </section>
        </div>
      </div>

      {hasTraffic ? (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <BreakdownPanel
              title="Detections by entity"
              description="Top entity types seen in this window."
              rows={usage.entities}
              emptyLabel="No DLP detections in this window."
            />
            <BreakdownPanel
              title="Providers"
              description="Requests per upstream provider."
              rows={usage.providers}
              emptyLabel="No provider traffic recorded."
            />
            <BreakdownPanel
              title="Top models"
              description="Most requested model ids."
              rows={usage.models}
              emptyLabel="No model traffic recorded."
            />
          </div>

          <RecentEventsTable projectId={projectId} events={usage.recentEvents} />
        </>
      ) : null}
    </div>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LoopIncidentsCard } from "@/components/app/loop-incidents-card";
import { LoopProtectionForm } from "@/components/app/loop-protection-form";
import { RangePicker } from "@/components/dashboard/range-picker";
import { canManageLoopProtection } from "@/lib/rbac";
import { getProjectContextForUser } from "@/lib/services/project-access";
import { getProjectLoopForUser } from "@/lib/services/loop-protection";
import { requireUser } from "@/lib/session";
import { parseUsageRange } from "@/lib/usage";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Loop protection" };

export default async function ProjectLoopPage({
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
  const context = await getProjectContextForUser(user.id, projectId);

  if (!context) {
    notFound();
  }

  const loop = await getProjectLoopForUser(user.id, projectId, range);

  return (
    <div className="space-y-4">
      <RangePicker
        projectId={projectId}
        active={range}
        error={error}
        basePath={`/projects/${projectId}/loop`}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <LoopProtectionForm
          projectId={projectId}
          range={range}
          canManage={canManageLoopProtection(context.role)}
          initial={{
            enabled: loop.enabled,
            windowSeconds: loop.windowSeconds,
            repeatThreshold: loop.repeatThreshold,
            action: loop.action,
            cooldownSeconds: loop.cooldownSeconds,
            fingerprintDimensions: loop.fingerprintDimensions,
            allowlistModels: loop.allowlistModels,
            isDefault: loop.isDefault,
          }}
        />
        <LoopIncidentsCard loop={loop} />
      </div>
    </div>
  );
}

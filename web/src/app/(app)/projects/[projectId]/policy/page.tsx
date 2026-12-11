import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DlpPolicyForm } from "@/components/app/dlp-policy-form";
import { canManageDlpPolicy } from "@/lib/rbac";
import { getDlpPolicyForUser } from "@/lib/services/dlp-policies";
import { getProjectContextForUser } from "@/lib/services/project-access";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "DLP policy" };

export default async function ProjectPolicyPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const user = await requireUser();
  const context = await getProjectContextForUser(user.id, projectId);

  if (!context) {
    notFound();
  }

  const policy = await getDlpPolicyForUser(user.id, projectId);

  return (
    <DlpPolicyForm
      projectId={projectId}
      canManage={canManageDlpPolicy(context.role)}
      initialPolicy={{
        action: policy.action,
        confidenceThreshold: policy.confidenceThreshold,
        entities: policy.entities,
        version: policy.version,
        isDefault: policy.isDefault,
      }}
    />
  );
}

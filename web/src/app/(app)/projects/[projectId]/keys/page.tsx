import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { GatewayKeysPanel } from "@/components/app/gateway-keys-panel";
import { canManageGatewayKeys } from "@/lib/rbac";
import { listGatewayKeysForUser } from "@/lib/services/gateway-keys";
import { getProjectContextForUser } from "@/lib/services/project-access";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "API keys" };

export default async function ProjectKeysPage({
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

  const keys = await listGatewayKeysForUser(user.id, projectId);

  return (
    <GatewayKeysPanel
      projectId={projectId}
      canManage={canManageGatewayKeys(context.role)}
      initialKeys={keys.map((key) => ({
        id: key.id,
        name: key.name,
        keyPrefix: key.keyPrefix,
        maskedKey: key.maskedKey,
        status: key.status,
        createdAtLabel: key.createdAt.toISOString().slice(0, 10),
        lastUsedAtLabel: key.lastUsedAt ? key.lastUsedAt.toISOString().slice(0, 10) : null,
        creatorLabel: key.creator.name ?? key.creator.email,
      }))}
    />
  );
}

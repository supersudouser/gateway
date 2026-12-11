import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ProjectTabs } from "@/components/app/project-tabs";
import { getProjectContextForUser } from "@/lib/services/project-access";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function ProjectLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const user = await requireUser();
  const context = await getProjectContextForUser(user.id, projectId);

  if (!context) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/overview"
          className="text-xs text-slate-500 transition hover:text-slate-300"
        >
          ← Back to overview
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            {context.project.name}
          </h1>
          <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] uppercase tracking-wide text-slate-300">
            {context.project.environment}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {context.organizationName} · Project security settings
        </p>
      </div>

      <ProjectTabs projectId={projectId} />

      {children}
    </div>
  );
}

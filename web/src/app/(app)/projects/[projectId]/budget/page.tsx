import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BudgetForm } from "@/components/app/budget-form";
import { BudgetUsageCard } from "@/components/app/budget-usage-card";
import { canManageBudget } from "@/lib/rbac";
import { getProjectBudgetForUser } from "@/lib/services/budgets";
import { getProjectContextForUser } from "@/lib/services/project-access";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Budgets" };

export default async function ProjectBudgetPage({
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

  const budget = await getProjectBudgetForUser(user.id, projectId);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <BudgetForm
        projectId={projectId}
        canManage={canManageBudget(context.role)}
        initial={{
          enabled: budget.enabled,
          period: budget.period,
          limitValue: budget.limitValue,
          warningThresholds: budget.warningThresholds,
          isDefault: budget.isDefault,
        }}
      />
      <BudgetUsageCard budget={budget} />
    </div>
  );
}

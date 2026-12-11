-- CreateEnum
CREATE TYPE "BudgetPeriod" AS ENUM ('hourly', 'daily', 'monthly');

-- CreateEnum
CREATE TYPE "BudgetMetric" AS ENUM ('requests');

-- AlterEnum
ALTER TYPE "AuditOutcome" ADD VALUE 'blocked_budget';

-- AlterTable
ALTER TABLE "audit_events" ADD COLUMN     "budget_limit" INTEGER,
ADD COLUMN     "budget_period" TEXT,
ADD COLUMN     "budget_used" INTEGER;

-- CreateTable
CREATE TABLE "project_budgets" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "period" "BudgetPeriod" NOT NULL DEFAULT 'daily',
    "metric" "BudgetMetric" NOT NULL DEFAULT 'requests',
    "limit_value" INTEGER NOT NULL,
    "warning_thresholds_json" JSONB NOT NULL DEFAULT '[50,80,90]',
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "project_budgets_project_id_key" ON "project_budgets"("project_id");

-- AddForeignKey
ALTER TABLE "project_budgets" ADD CONSTRAINT "project_budgets_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

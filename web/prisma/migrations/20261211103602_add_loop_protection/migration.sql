-- CreateEnum
CREATE TYPE "LoopAction" AS ENUM ('block', 'cooldown');

-- AlterEnum
ALTER TYPE "AuditOutcome" ADD VALUE 'blocked_loop';

-- AlterTable
ALTER TABLE "audit_events" ADD COLUMN     "loop_action" TEXT,
ADD COLUMN     "loop_cooldown_until" TIMESTAMP(3),
ADD COLUMN     "loop_fingerprint" TEXT,
ADD COLUMN     "loop_repeat_count" INTEGER,
ADD COLUMN     "loop_window_seconds" INTEGER;

-- CreateTable
CREATE TABLE "project_loop_protection" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "window_seconds" INTEGER NOT NULL DEFAULT 60,
    "repeat_threshold" INTEGER NOT NULL DEFAULT 5,
    "action" "LoopAction" NOT NULL DEFAULT 'block',
    "cooldown_seconds" INTEGER NOT NULL DEFAULT 300,
    "fingerprint_dimensions_json" JSONB NOT NULL DEFAULT '["api_key","provider","model","prompt"]',
    "allowlist_models_json" JSONB NOT NULL DEFAULT '[]',
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_loop_protection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "project_loop_protection_project_id_key" ON "project_loop_protection"("project_id");

-- AddForeignKey
ALTER TABLE "project_loop_protection" ADD CONSTRAINT "project_loop_protection_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

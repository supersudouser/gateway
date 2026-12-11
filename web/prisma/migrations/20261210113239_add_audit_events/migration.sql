-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('allowed', 'redacted', 'blocked_pii', 'blocked_prompt_injection', 'blocked_dlp_unavailable', 'error');

-- CreateTable
CREATE TABLE "audit_events" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "api_key_id" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "outcome" "AuditOutcome" NOT NULL,
    "status_code" INTEGER NOT NULL,
    "pii_detected" BOOLEAN NOT NULL DEFAULT false,
    "dlp_action" TEXT,
    "violation_count" INTEGER NOT NULL DEFAULT 0,
    "entity_types_json" JSONB NOT NULL DEFAULT '[]',
    "latency_ms" INTEGER,
    "dlp_latency_ms" INTEGER,
    "upstream_latency_ms" INTEGER,
    "error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_events_project_id_created_at_idx" ON "audit_events"("project_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "audit_events_project_id_outcome_idx" ON "audit_events"("project_id", "outcome");

-- CreateIndex
CREATE INDEX "audit_events_project_id_provider_idx" ON "audit_events"("project_id", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "audit_events_project_id_request_id_key" ON "audit_events"("project_id", "request_id");

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_api_key_id_fkey" FOREIGN KEY ("api_key_id") REFERENCES "gateway_api_keys"("id") ON DELETE SET NULL ON UPDATE CASCADE;

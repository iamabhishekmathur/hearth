-- ──────────────────────────────────────────────────────────────────────────
-- Tool actions waiting for a person.
--
-- When an unattended run (routine, task, sub-agent) calls a tool whose policy
-- level is `ask`, nobody is there to answer. The exact call is stored here and
-- NOT executed. When a person approves it, it runs once. Rows survive a
-- restart. Only used when the org's `permissions` feature flag is on.
-- ──────────────────────────────────────────────────────────────────────────

CREATE TABLE "tool_action_requests" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "routine_id" TEXT,
  "routine_run_id" TEXT,
  "task_id" TEXT,
  "session_id" TEXT,
  "tool_name" TEXT NOT NULL,
  "integration_id" TEXT,
  "input" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "reviewer_id" TEXT,
  "reviewer_comment" TEXT,
  "error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "resolved_at" TIMESTAMP(3),

  CONSTRAINT "tool_action_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "tool_action_requests_org_id_status_idx" ON "tool_action_requests" ("org_id", "status");
CREATE INDEX "tool_action_requests_user_id_status_idx" ON "tool_action_requests" ("user_id", "status");

ALTER TABLE "tool_action_requests"
  ADD CONSTRAINT "tool_action_requests_org_id_fkey"
  FOREIGN KEY ("org_id") REFERENCES "orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tool_action_requests"
  ADD CONSTRAINT "tool_action_requests_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tool_action_requests"
  ADD CONSTRAINT "tool_action_requests_routine_id_fkey"
  FOREIGN KEY ("routine_id") REFERENCES "routines"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tool_action_requests"
  ADD CONSTRAINT "tool_action_requests_task_id_fkey"
  FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "tool_action_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tool_action_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY "tool_action_requests_tenant_isolation" ON "tool_action_requests"
  USING (hearth_rls_check(org_id)) WITH CHECK (hearth_rls_check(org_id));

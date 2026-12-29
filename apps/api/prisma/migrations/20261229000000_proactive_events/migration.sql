-- ──────────────────────────────────────────────────────────────────────────
-- Proactive help: the log of background checks.
--
-- One row per outside event (a Slack message that mentions someone): who it was
-- checked for and how it ended. It never holds the message. `event_key` makes
-- sure one event is handled once. Rows are removed after 30 days.
-- ──────────────────────────────────────────────────────────────────────────

CREATE TABLE "proactive_events" (
  "id" TEXT NOT NULL,
  "org_id" TEXT NOT NULL,
  "user_id" TEXT,
  "source" TEXT NOT NULL,
  "event_key" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "task_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "proactive_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "proactive_events_org_id_event_key_key" ON "proactive_events" ("org_id", "event_key");
CREATE INDEX "proactive_events_org_id_created_at_idx" ON "proactive_events" ("org_id", "created_at");
CREATE INDEX "proactive_events_user_id_created_at_idx" ON "proactive_events" ("user_id", "created_at");

ALTER TABLE "proactive_events"
  ADD CONSTRAINT "proactive_events_org_id_fkey"
  FOREIGN KEY ("org_id") REFERENCES "orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "proactive_events"
  ADD CONSTRAINT "proactive_events_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "proactive_events"
  ADD CONSTRAINT "proactive_events_task_id_fkey"
  FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "proactive_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "proactive_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY "proactive_events_tenant_isolation" ON "proactive_events"
  USING (hearth_rls_check(org_id)) WITH CHECK (hearth_rls_check(org_id));

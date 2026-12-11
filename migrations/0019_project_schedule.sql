ALTER TABLE "projects" ADD CONSTRAINT "projects_tenant_id_id_unique" UNIQUE ("tenant_id", "id");

CREATE TABLE IF NOT EXISTS "project_schedule_tasks" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE CASCADE,
    "project_id" uuid NOT NULL,
    "parent_id" uuid,
    CONSTRAINT "project_schedule_tasks_project_id_id_unique" UNIQUE ("project_id", "id"),
    "title" text NOT NULL,
    "chapter_name" text NOT NULL,
    "start_date" date NOT NULL,
    "end_date" date NOT NULL,
    "progress_pct" integer NOT NULL DEFAULT 0,
    "status" text NOT NULL,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT "project_schedule_tasks_project_fkey" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id") ON DELETE CASCADE,
    CONSTRAINT "project_schedule_tasks_parent_fkey" FOREIGN KEY ("project_id", "parent_id") REFERENCES "project_schedule_tasks"("project_id", "id") ON DELETE RESTRICT,
    CONSTRAINT "project_schedule_tasks_dates_check" CHECK (start_date <= end_date),
    CONSTRAINT "project_schedule_tasks_progress_check" CHECK (progress_pct BETWEEN 0 AND 100),
    CONSTRAINT "project_schedule_tasks_status_check" CHECK (status IN ('pending', 'in_progress', 'completed', 'delayed'))
);

CREATE INDEX IF NOT EXISTS "project_schedule_tasks_tenant_project_idx"
    ON "project_schedule_tasks" ("tenant_id", "project_id", "start_date", "end_date");

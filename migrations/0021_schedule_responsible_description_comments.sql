ALTER TABLE project_schedule_tasks
    ADD COLUMN assigned_user_id uuid REFERENCES users("id") ON DELETE SET NULL,
    ADD COLUMN description text,
    ADD COLUMN comments jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE project_schedule_tasks
    ADD CONSTRAINT project_schedule_tasks_description_length_check CHECK (description IS NULL OR char_length(description) <= 20000),
    ADD CONSTRAINT project_schedule_tasks_comments_array_check CHECK (jsonb_typeof(comments) = 'array');

CREATE INDEX project_schedule_tasks_assignee_idx
    ON project_schedule_tasks (tenant_id, assigned_user_id)
    WHERE assigned_user_id IS NOT NULL;

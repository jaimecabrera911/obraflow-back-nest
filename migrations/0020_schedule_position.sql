ALTER TABLE project_schedule_tasks ADD COLUMN position integer NOT NULL DEFAULT 0;

WITH ordered AS (
    SELECT id, ROW_NUMBER() OVER (
        PARTITION BY tenant_id, project_id, status
        ORDER BY start_date, created_at, id
    ) - 1 AS sort_index
    FROM project_schedule_tasks
    WHERE parent_id IS NULL
)
UPDATE project_schedule_tasks AS task
SET position = ordered.sort_index
FROM ordered
WHERE task.id = ordered.id;

ALTER TABLE project_schedule_tasks DROP COLUMN chapter_name;

CREATE INDEX project_schedule_tasks_root_order_idx
    ON project_schedule_tasks (tenant_id, project_id, status, position, id)
    WHERE parent_id IS NULL;

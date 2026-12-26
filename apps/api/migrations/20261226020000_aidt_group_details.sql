-- Group identity belongs to the project directory, independently of the editable workshop snapshot.
ALTER TABLE aidt_project_groups
  ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}'::jsonb;

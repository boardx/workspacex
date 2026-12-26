-- Scope delegation to an existing project membership. Deleting a membership
-- removes its grant, and accepting a later invitation starts with a clean role.
ALTER TABLE general_project_members
  ADD COLUMN IF NOT EXISTS aidt_admin boolean NOT NULL DEFAULT false
    CHECK (NOT aidt_admin OR role = 'collaborator');

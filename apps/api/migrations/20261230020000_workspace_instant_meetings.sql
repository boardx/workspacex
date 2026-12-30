-- A NULL room is an invitation-only instant meeting. A composite foreign key
-- does not check or cascade rows with a NULL key component, so first give all
-- meetings a direct tenant lifecycle. Keep the room FK for linked meetings.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'workspace_meetings'::regclass
       AND conname = 'workspace_meetings_org_id_fkey'
  ) THEN
    ALTER TABLE workspace_meetings ADD CONSTRAINT workspace_meetings_org_id_fkey
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE workspace_meetings ALTER COLUMN room_id DROP NOT NULL;

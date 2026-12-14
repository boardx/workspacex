-- Mirror agent_versions_accepted_run_read on agents so accepted runs
-- (including MCP snapshot capture `JOIN agents a ... FOR SHARE OF a`)
-- remain readable for the pinned agent throughout run execution.
DROP POLICY IF EXISTS agents_accepted_run_read ON agents;
CREATE POLICY agents_accepted_run_read ON agents FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM agent_runs r
    WHERE r.org_id = current_setting('app.current_org', true)
      AND r.agent_id = agents.id
      AND r.catalog_snapshot_readable
  )
);

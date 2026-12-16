-- A segment or instance belongs to its original tenant. Its frozen template can
-- belong to that tenant (legacy rows) or to the platform. Never resolve an old
-- reference by key alone: the owners can have different content at the same v1.
-- The migrator runs this file in one transaction. Temporarily allow the table
-- owner to backfill every tenant, including frozen organizations.
ALTER TABLE canvas_template_bindings NO FORCE ROW LEVEL SECURITY;
ALTER TABLE canvas_instances NO FORCE ROW LEVEL SECURITY;
ALTER TABLE canvas_template_bindings ADD COLUMN IF NOT EXISTS template_org_id text;
ALTER TABLE canvas_instances ADD COLUMN IF NOT EXISTS template_org_id text;
UPDATE canvas_template_bindings SET template_org_id = org_id WHERE template_org_id IS NULL;
UPDATE canvas_instances SET template_org_id = org_id WHERE template_org_id IS NULL;
ALTER TABLE canvas_template_bindings FORCE ROW LEVEL SECURITY;
ALTER TABLE canvas_instances FORCE ROW LEVEL SECURITY;

-- The defaults support old writers during rolling deployment. New writers
-- explicitly persist the template owner, independently of the project tenant.
ALTER TABLE canvas_template_bindings
  ALTER COLUMN template_org_id SET DEFAULT current_setting('app.current_org', true),
  ALTER COLUMN template_org_id SET NOT NULL,
  DROP CONSTRAINT IF EXISTS canvas_template_bindings_template_owner,
  ADD CONSTRAINT canvas_template_bindings_template_owner
    CHECK (template_org_id IN (org_id, 'org-platform')),
  DROP CONSTRAINT IF EXISTS canvas_template_bindings_template_fk,
  ADD CONSTRAINT canvas_template_bindings_template_fk
    FOREIGN KEY (template_org_id, template_key, template_version)
    REFERENCES canvas_templates (org_id, key, version);

ALTER TABLE canvas_instances
  ALTER COLUMN template_org_id SET DEFAULT current_setting('app.current_org', true),
  ALTER COLUMN template_org_id SET NOT NULL,
  DROP CONSTRAINT IF EXISTS canvas_instances_template_owner,
  ADD CONSTRAINT canvas_instances_template_owner
    CHECK (template_org_id IN (org_id, 'org-platform')),
  DROP CONSTRAINT IF EXISTS canvas_instances_template_fk,
  ADD CONSTRAINT canvas_instances_template_fk
    FOREIGN KEY (template_org_id, template_key, template_version)
    REFERENCES canvas_templates (org_id, key, version);

CREATE INDEX IF NOT EXISTS canvas_template_bindings_owner_idx
  ON canvas_template_bindings (template_org_id, template_key, template_version, org_id);
CREATE INDEX IF NOT EXISTS canvas_instances_owner_idx
  ON canvas_instances (template_org_id, template_key, template_version, org_id);

-- An archived release remains readable solely for resolving an existing
-- reference in this tenant. The tenant policies on both tables still apply.
DROP POLICY IF EXISTS canvas_templates_platform_read ON canvas_templates;
CREATE POLICY canvas_templates_platform_read ON canvas_templates FOR SELECT
  USING (org_id = 'org-platform' AND visibility = 'org-wide' AND (
    status = 'published' OR (
      status = 'archived' AND archived_from = 'published' AND (
        EXISTS (SELECT 1 FROM canvas_template_bindings b
                 WHERE b.org_id = current_setting('app.current_org', true)
                   AND b.template_org_id = canvas_templates.org_id
                   AND b.template_key = canvas_templates.key
                   AND b.template_version = canvas_templates.version)
        OR EXISTS (SELECT 1 FROM canvas_instances i
                    WHERE i.org_id = current_setting('app.current_org', true)
                      AND i.template_org_id = canvas_templates.org_id
                      AND i.template_key = canvas_templates.key
                      AND i.template_version = canvas_templates.version)
      )
    )
  ));

-- Platform management needs a total, never a list of other tenants' bindings.
-- Only the function owner gets the additional policy (needed under FORCE RLS
-- on managed Postgres). The function also checks scope when owned by a role
-- with BYPASSRLS. The unique segment/key constraint makes COUNT(*) exact.
DROP POLICY IF EXISTS canvas_platform_usage_owner ON canvas_template_bindings;
CREATE POLICY canvas_platform_usage_owner ON canvas_template_bindings
  FOR SELECT TO CURRENT_USER
  USING (template_org_id = 'org-platform' AND current_setting('app.current_org', true) = 'org-platform');

CREATE OR REPLACE FUNCTION canvas_template_usage(p_owner text, p_key text, p_version integer)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT count(*) FROM public.canvas_template_bindings b
   WHERE b.template_org_id = p_owner AND b.template_key = p_key AND b.template_version = p_version
     AND (b.org_id = current_setting('app.current_org', true)
          OR (p_owner = 'org-platform' AND current_setting('app.current_org', true) = 'org-platform'))
$$;
REVOKE ALL ON FUNCTION canvas_template_usage(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION canvas_template_usage(text, text, integer) TO app_rw;

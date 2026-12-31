// Operator-only. Clients must be dedicated, already connected pg.Client instances.
// No environment, filesystem or credential access, and no account management.
const group = "app_platform_org_catalog_ro";
class CatalogError extends Error {}

async function transaction(client, readOnly, commit, run) {
  try {
    await client.query(readOnly ? "BEGIN READ ONLY" : "BEGIN");
    await client.query("SET LOCAL search_path = pg_catalog, public, pg_temp");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '15s'");
    const result = await run();
    await client.query(commit ? "COMMIT" : "ROLLBACK");
    return result;
  } catch (error) {
    // Never propagate server diagnostics, queries or connection info.
    try { await client.query("ROLLBACK"); } catch { throw new CatalogError("CATALOG_ROLLBACK_FAILED"); }
    if (error instanceof CatalogError) throw error;
    throw new CatalogError("CATALOG_QUERY_FAILED");
  }
}

async function checkBoundary(client, user) {
  if (typeof user !== "string" || !/^[a-z_][a-z0-9_]{0,62}$/.test(user) || user.startsWith("pg_")
    || [group, "postgres", "app_rw", "app_diag_ro", "app_billing_tariff_writer"].includes(user)) {
    throw new CatalogError("INVALID_CATALOG_LOGIN");
  }
  const { rows } = await client.query(`
    SELECT r.rolname, has_function_privilege(r.oid, 'public.kernel_is_table_owner_of(regclass)', 'EXECUTE') AS executable, (
      r.rolcanlogin = (r.rolname = $1) AND r.rolinherit
      AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolreplication OR r.rolcreatedb OR r.rolcreaterole)
      AND pg_has_role(r.oid, $2::name, 'USAGE') AND NOT pg_has_role(r.oid, 'app_rw', 'MEMBER')
      AND NOT EXISTS (
        SELECT FROM pg_auth_members m WHERE (m.member = r.oid OR m.roleid = r.oid)
          AND NOT (m.member = to_regrole($1) AND m.roleid = to_regrole($2) AND NOT m.admin_option)
          -- PG16+ may give the creator ADMIN only. Older versions have no
          -- independent SET flag and cannot qualify for this exception.
          AND NOT (m.roleid = r.oid AND m.admin_option
            AND to_jsonb(m) @> '{"set_option":false,"inherit_option":false}'::jsonb
            AND m.member IN (
              SELECT oid FROM pg_roles WHERE rolname = 'postgres' AND rolsuper
              UNION ALL SELECT relowner FROM pg_class WHERE oid = 'public.organizations'::regclass)))
      AND NOT has_database_privilege(r.oid, current_database(), 'CREATE')
      AND NOT EXISTS (SELECT FROM pg_shdepend d WHERE d.refclassid = 'pg_authid'::regclass
        AND d.refobjid = r.oid AND d.deptype = 'o')
      AND NOT EXISTS (SELECT FROM pg_namespace n WHERE has_schema_privilege(r.oid, n.oid, 'CREATE,USAGE WITH GRANT OPTION'))
      AND NOT EXISTS (SELECT FROM pg_class c WHERE CASE WHEN c.relkind = 'S'
        THEN has_sequence_privilege(r.oid, c.oid, 'USAGE,UPDATE,SELECT') ELSE false END)
      AND has_schema_privilege(r.oid, 'public', 'USAGE')
      AND has_column_privilege(r.oid, 'public.organizations', 'id', 'SELECT')
      AND has_column_privilege(r.oid, 'public.organizations', 'name', 'SELECT')
      AND has_column_privilege(r.oid, 'public.organizations', 'kind', 'SELECT')
      AND NOT EXISTS (
        SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
          AND c.relkind IN ('r','p','v','m','f') AND (
            has_table_privilege(r.oid, c.oid, 'SELECT,DELETE,TRUNCATE,TRIGGER')
            OR has_any_column_privilege(r.oid, c.oid, 'INSERT,UPDATE,REFERENCES,SELECT WITH GRANT OPTION')
            OR EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0
              AND NOT a.attisdropped AND (c.oid <> 'public.organizations'::regclass OR a.attname NOT IN ('id','name','kind'))
              AND has_column_privilege(r.oid, c.oid, a.attnum, 'SELECT'))))
      AND NOT EXISTS (
        SELECT FROM pg_proc p, aclexplode(p.proacl) acl
        WHERE acl.grantee = r.oid AND (acl.is_grantable OR p.oid <> 'public.kernel_is_table_owner_of(regclass)'::regprocedure))
    ) AS safe FROM pg_roles r WHERE r.rolname IN ($1,$2)`, [user, group]);
  if (rows.length !== 2 || rows.some((row) => row.safe !== true)) {
    throw new CatalogError("UNSAFE_CATALOG_ROLE");
  }
  // FORCE RLS with a missing policy silently returns an empty directory.
  const policy = await client.query(`
    SELECT relrowsecurity AND relforcerowsecurity AND polpermissive AND polroles = ARRAY[to_regrole($1)::oid]
      AND polcmd IN ('*', 'r') AND pg_get_expr(polqual, polrelid) = $$(kind = 'organization'::text)$$
      AND NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.kernel_is_table_owner_of(regclass)'::regprocedure)
      AS safe FROM pg_policy JOIN pg_class ON pg_class.oid = polrelid
    WHERE polrelid = 'public.organizations'::regclass AND polname = 'platform_org_catalog_metadata'`, [group]);
  if (policy.rows[0]?.safe !== true) throw new CatalogError("UNSAFE_CATALOG_POLICY");
  return rows.every((row) => row.executable === true);
}

async function readDirectory(client) {
  const result = await client.query(`
    SELECT row_security_active('public.organizations') AND COALESCE(current_setting('app.current_org', true), '') = '' AS safe,
      EXISTS (SELECT id, name, kind FROM public.organizations
        WHERE kind = 'organization' AND name ILIKE '%' ORDER BY id LIMIT 1) AS listed,
      EXISTS (SELECT FROM public.organizations WHERE kind IS DISTINCT FROM 'organization') AS unexpected`);
  if (result.rows[0]?.safe !== true || result.rows[0].unexpected !== false) {
    throw new CatalogError("UNSAFE_CATALOG_VISIBILITY");
  }
  return { verified: true, hasOrganizations: result.rows[0].listed };
}

export async function repairPlatformOrgCatalog(ownerClient, catalogUser, { apply = false, sql } = {}) {
  // Extract only the reviewed function grant from provisioning/platform-org-catalog.sql.
  // Never execute the surrounding provisioning DDL, even on first use.
  const grants = typeof sql === "string" && sql.match(/^GRANT EXECUTE ON FUNCTION kernel_is_table_owner_of\(regclass\) TO app_platform_org_catalog_ro;[ \t]*$/gm);
  if (!grants || grants.length !== 1) throw new CatalogError("INVALID_CATALOG_GRANT");
  return transaction(ownerClient, false, apply === true, async () => {
    await ownerClient.query("SELECT pg_advisory_xact_lock(hashtextextended('workspacex:platform-org-catalog', 0))");
    const changed = !await checkBoundary(ownerClient, catalogUser);
    if (changed) {
      await ownerClient.query(grants[0]);
      if (!await checkBoundary(ownerClient, catalogUser)) throw new CatalogError("MISSING_CATALOG_EXECUTE");
    }
    const { rows } = await ownerClient.query(`
      SELECT pg_has_role(session_user, $1::name, CASE WHEN current_setting('server_version_num')::int >= 160000
        THEN 'SET' ELSE 'MEMBER' END) AS can_set`, [catalogUser]);
    if (rows[0]?.can_set !== true) {
      // Never extend the operator's role. Verify via the dedicated connection.
      return { verified: false, hasOrganizations: null, applied: apply === true, changed };
    }
    await ownerClient.query(`SET LOCAL ROLE "${catalogUser}"`);
    return { ...await readDirectory(ownerClient), applied: apply === true, changed };
  });
}

export async function verifyPlatformOrgCatalog(connectedReaderClient) {
  return transaction(connectedReaderClient, true, false, async () => {
    const { rows } = await connectedReaderClient.query("SELECT session_user AS login, session_user = current_user AS direct");
    if (!rows[0]?.direct) throw new CatalogError("UNSAFE_CATALOG_SESSION");
    if (!await checkBoundary(connectedReaderClient, rows[0].login)) throw new CatalogError("MISSING_CATALOG_EXECUTE");
    return readDirectory(connectedReaderClient);
  });
}

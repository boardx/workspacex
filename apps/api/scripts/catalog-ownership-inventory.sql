-- psql -X -v ON_ERROR_STOP=1 -f catalog-ownership-inventory.sql
-- Run against the pre-migration database using a read-only audit identity
-- permitted to see every tenant. row_security=off fails on partial visibility.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL row_security = off;

WITH definitions AS (
  SELECT 'agent' AS kind, a.org_id, a.id, a.stable_name, a.name, a.status, a.publish_state AS state
    FROM agents a
  UNION ALL SELECT 'skill', s.org_id, s.id, s.stable_name, s.name, s.status, NULL FROM skills s
  UNION ALL SELECT 'declarative-skill', s.org_id, s.id, NULL, s.name, s.status, NULL FROM skill_contracts s
)
SELECT *, count(*) OVER (PARTITION BY kind, lower(name)) AS matching_names
FROM definitions ORDER BY kind,name,org_id,id;

SELECT 'agent' AS kind, org_id, agent_id AS entity_id, id AS version_id, semantic_label AS version,
       published_at IS NOT NULL AS published FROM agent_versions
UNION ALL SELECT 'skill',org_id,skill_id,id,semantic_label,published FROM skill_versions
UNION ALL SELECT 'declarative-skill',org_id,skill_id,id,version_number::text,state='已生效' FROM skill_contract_versions
ORDER BY 1,2,3,4;

SELECT kind,entity_id,version_id,published_at FROM ai_catalog_publications ORDER BY 1,2,3;
SELECT org_id,kind,origin_id,origin_version_id,local_id,local_version_id FROM ai_catalog_enablements ORDER BY 1,2,3,4;
SELECT org_id,id,agent_id,agent_version_id,skill_version_ids FROM agent_runs ORDER BY org_id,id;
SELECT org_id,mount_id,thread_id,skill_id,version_id FROM thread_skill_mounts ORDER BY org_id,mount_id;
SELECT org_id,id AS agent_version_id,skill_version_ids FROM agent_versions ORDER BY org_id,id;

-- Enumerate every incoming FK and count references to each referenced object.
-- Generate only SELECTs, preserving column pairing for multi-column FKs.
SELECT format(
  'SELECT %L AS source_table,%L AS fk,p.org_id,p.id,count(*) AS refs FROM %s c JOIN %s p ON %s GROUP BY p.org_id,p.id ORDER BY p.org_id,p.id',
  con.conrelid::regclass::text, con.conname, con.conrelid::regclass, con.confrelid::regclass,
  string_agg(format('c.%I=p.%I',src.attname,dst.attname),' AND ' ORDER BY cols.n)
)
FROM pg_constraint con
CROSS JOIN LATERAL unnest(con.conkey,con.confkey) WITH ORDINALITY AS cols(srcnum,dstnum,n)
JOIN pg_attribute src ON src.attrelid=con.conrelid AND src.attnum=cols.srcnum
JOIN pg_attribute dst ON dst.attrelid=con.confrelid AND dst.attnum=cols.dstnum
WHERE con.contype='f' AND con.confrelid IN ('agents'::regclass,'agent_versions'::regclass,
 'skills'::regclass,'skill_versions'::regclass,'skill_contracts'::regclass,'skill_contract_versions'::regclass)
GROUP BY con.conrelid,con.confrelid,con.conname ORDER BY con.conrelid::regclass::text,con.conname
\gexec
COMMIT;

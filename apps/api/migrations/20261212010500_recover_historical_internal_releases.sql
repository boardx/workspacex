-- A historical parent grant matches org_id only where the preceding migration
-- corroborated ownership. New assets have no historical parent grant.
ALTER TABLE agents NO FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_versions NO FORCE ROW LEVEL SECURITY;
ALTER TABLE skills NO FORCE ROW LEVEL SECURITY;
ALTER TABLE skill_versions NO FORCE ROW LEVEL SECURITY;
ALTER TABLE skill_contracts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE skill_contract_versions NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_legacy_access NO FORCE ROW LEVEL SECURITY;
-- Only the definitions proven above can carry historical organization releases
-- into the new ledger. An explicit disabled/team listing vetoes wider visibility.
ALTER TABLE ai_catalog_publications NO FORCE ROW LEVEL SECURITY;
ALTER TABLE capability_listings NO FORCE ROW LEVEL SECURITY;
INSERT INTO ai_catalog_publications(kind,entity_id,version_id,published_by,published_at,publisher_org_id,audience)
 SELECT 'agent',a.id,v.id,v.creator_id,v.published_at,a.org_id,'internal'
 FROM ai_catalog_legacy_access o JOIN agents a ON o.version_id IS NULL AND o.kind='agent' AND a.id=o.entity_id AND a.org_id=o.org_id
 JOIN agent_versions v ON v.id=a.published_version_id AND v.agent_id=a.id AND v.org_id=a.org_id
 WHERE EXISTS(SELECT 1 FROM ai_catalog_legacy_access g WHERE g.org_id=o.org_id AND g.kind=o.kind AND g.entity_id=o.entity_id AND g.version_id=v.id)
 AND a.status='enabled' AND a.publish_state='运行中' AND a.visibility='全组织可用' AND v.published_at IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM capability_listings l WHERE l.kind='agent' AND l.org_id=a.org_id AND l.id=a.id
   AND (NOT l.enabled OR l.scope<>'org-wide'))
 UNION ALL
 SELECT 'skill',s.id,v.id,v.creator_id,v.created_at,s.org_id,'internal'
 FROM ai_catalog_legacy_access o JOIN skills s ON o.version_id IS NULL AND o.kind='skill' AND s.id=o.entity_id AND s.org_id=o.org_id
 JOIN capability_listings l ON l.kind='skill' AND l.org_id=s.org_id AND l.id=s.id AND l.enabled AND l.scope='org-wide'
 JOIN LATERAL (SELECT sv.id,sv.creator_id,sv.created_at FROM skill_versions sv
   WHERE sv.org_id=s.org_id AND sv.skill_id=s.id AND sv.published ORDER BY sv.created_at DESC,sv.id DESC LIMIT 1) v ON true
 WHERE EXISTS(SELECT 1 FROM ai_catalog_legacy_access g WHERE g.org_id=o.org_id AND g.kind=o.kind AND g.entity_id=o.entity_id AND g.version_id=v.id)
 AND s.status='enabled'
 UNION ALL
 SELECT 'skill-contract',s.id,v.id,v.created_by,v.created_at,s.org_id,'internal'
 FROM ai_catalog_legacy_access o JOIN skill_contracts s ON o.version_id IS NULL AND o.kind='skill-contract' AND s.id=o.entity_id AND s.org_id=o.org_id
 JOIN skill_contract_versions v ON v.id=s.current_version_id AND v.skill_id=s.id AND v.org_id=s.org_id
 WHERE EXISTS(SELECT 1 FROM ai_catalog_legacy_access g WHERE g.org_id=o.org_id AND g.kind=o.kind AND g.entity_id=o.entity_id AND g.version_id=v.id)
 AND s.status='已启用' AND s.visibility='org-wide' AND NOT s.archived AND v.state='已生效'
 AND NOT EXISTS(SELECT 1 FROM capability_listings l WHERE l.kind='skill' AND l.org_id=s.org_id AND l.id=s.id
   AND (NOT l.enabled OR l.scope<>'org-wide'))
 ON CONFLICT DO NOTHING;
ALTER TABLE capability_listings FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_publications FORCE ROW LEVEL SECURITY;
ALTER TABLE agents FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE skills FORCE ROW LEVEL SECURITY;
ALTER TABLE skill_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE skill_contracts FORCE ROW LEVEL SECURITY;
ALTER TABLE skill_contract_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_catalog_legacy_access FORCE ROW LEVEL SECURITY;

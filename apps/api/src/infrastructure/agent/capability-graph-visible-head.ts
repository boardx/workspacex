/** The caller may read its historical draft or an explicitly released current version. */
export const CAPABILITY_GRAPH_VISIBLE_HEAD = `FROM agents a LEFT JOIN agent_versions v
             ON v.id=a.published_version_id AND v.agent_id=a.id AND v.org_id IS NULL AND v.published_at IS NOT NULL
           LEFT JOIN ai_catalog_legacy_access g ON g.org_id=$1 AND g.kind='agent' AND g.entity_id=a.id AND g.version_id IS NULL
             AND (a.published_version_id IS NULL OR ai_catalog_legacy_version_runnable('agent',a.id,v.id))
           LEFT JOIN ai_catalog_managed managed ON $1='org-platform' AND managed.kind='agent' AND managed.entity_id=a.id
          WHERE a.id=$2 AND a.org_id IS NULL AND (
            managed.entity_id IS NOT NULL OR g.entity_id IS NOT NULL
            OR (a.status='enabled' AND a.publish_state='运行中' AND a.visibility='全组织可用' AND EXISTS (
              SELECT 1 FROM ai_catalog_publications pub WHERE pub.kind='agent' AND pub.entity_id=a.id AND pub.version_id=v.id
            ))
          )`;

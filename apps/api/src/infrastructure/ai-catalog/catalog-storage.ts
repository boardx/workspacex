import { randomUUID } from "node:crypto";
import { ACTIVE_AGENT_VERSION } from "../agent/published-agent-sql";
import { reviewAuditSql } from "./author-storage";
import { WorkSkillStableId } from "@repo/contracts/work-skill-meta";
import type { z } from "zod";
import {
  AgentWrite,
  Entry,
  PLATFORM_CATALOG_ORG_ID,
  type Kind,
  type OrganizationList,
  type Write,
} from "@repo/contracts/ai-catalog-admin";
import type { TenantSession } from "../../application/ports/database.port";
import {
  createCatalogAgent,
  updateCatalogAgent,
  publishCatalogAgent,
  disableCatalogAgent,
} from "./agent-adapter";
import {
  createCatalogSkill,
  appendCatalogSkillDraft,
  publishCatalogSkill,
  disableCatalogSkill,
} from "../skill/ai-catalog-skill-storage";

// The member directory and the organization admin filters must see the same
// targeted offers, including upgrades where the tenant still uses an older pin.
function latestOffersSql(kind: "$1" | "$6") {
  // Local authoring also logs "disable". Require a tenant enablement receipt
  // and an explicit stop, never infer a stop from a missing version pin.
  return `SELECT offer.*, NOT offer.tenant_enabled AND EXISTS (
            SELECT 1 FROM ai_catalog_changes c JOIN ai_catalog_enablement_receipts r
              ON r.org_id=c.org_id AND r.kind=c.kind AND r.origin_id=c.entity_id
            WHERE c.org_id=current_setting('app.current_org',true) AND c.kind=${kind}
              AND c.action='disable' AND c.entity_id=offer.entity_id
          ) AS tenant_disabled
          FROM (SELECT latest.*,
           EXISTS (SELECT 1 FROM ai_catalog_enablements e
             WHERE e.org_id=current_setting('app.current_org',true) AND e.kind=${kind}
               AND e.origin_id=latest.entity_id AND e.origin_version_id=latest.version_id) AS enabled,
           EXISTS (SELECT 1 FROM ai_catalog_enablements e
             WHERE e.org_id=current_setting('app.current_org',true) AND e.kind=${kind}
               AND e.origin_id=latest.entity_id) AS tenant_enabled
          FROM (SELECT DISTINCT ON(entity_id) * FROM ai_catalog_offers(${kind})
                WHERE available ORDER BY entity_id, published_at DESC, version_id DESC) latest) offer`;
}

// Only the owner can read a private head. Public offers and active library
// snapshots are added below, never used as input to detail or write operations.
const localAgent = `
  SELECT a.id, a.name, a.avatar, a.role AS description, 'agent'::text AS entity_type,
         a.published_version_id AS version_id, a.status='enabled' AS enabled,
         (a.publish_state='运行中' AND release.published) AS published,
         (a.creator_id=current_setting('app.current_user_id',true) OR
           (a.creator_id IS NULL AND $1='org-platform')) AS authored_by_me,
         a.creator_id=current_setting('app.current_user_id',true) AS created_by_me, draft.has_draft,
         (SELECT ${reviewAuditSql} || jsonb_build_object('status',status)
            FROM ai_catalog_submissions WHERE kind='agent' AND org_id=$1
              AND entity_id=a.id AND version_id=a.published_version_id) AS review_status
    FROM agents a
    CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM ai_catalog_publications p
      WHERE p.kind='agent' AND p.entity_id=a.id AND p.version_id=a.published_version_id) AS published) release
    CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM ai_catalog_agent_drafts d
      WHERE d.org_id=$1 AND d.agent_id=a.id) AS has_draft) draft
   WHERE a.org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform')
     AND (NULLIF(current_setting('app.current_user_id',true),'') IS NULL
       OR a.creator_id=current_setting('app.current_user_id',true)
       OR (release.published AND NOT draft.has_draft))
     AND ($4::text IS NULL OR a.id=$4)`;

const localSkill = `
  SELECT sk.id, sk.name, 'skill'::text AS entity_type,
         (SELECT ${reviewAuditSql} || jsonb_build_object('status',status)
            FROM ai_catalog_submissions WHERE kind='skill' AND org_id=$1
              AND entity_id=sk.id AND version_id=v.id) AS review_status,
         sk.creator_id=NULLIF(current_setting('app.current_user_id',true),'') AS authored_by_me,
         COALESCE(v.manifest->>'description','') AS description,
         v.id AS version_id, COALESCE(v.published,false) AND release.published AS published,
         sk.status='enabled' AS enabled, false AS has_draft,
         COALESCE(sce.stable_id, CASE WHEN v.published AND (sk.org_id IS NULL OR EXISTS (
           SELECT 1 FROM ai_catalog_enablements ae
            WHERE ae.org_id=sk.org_id AND ae.kind='skill' AND ae.local_id=sk.id AND ae.local_version_id=v.id
         )) THEN v.manifest#>>'{work,stableId}' END) AS work_skill_id
    FROM skills sk
    LEFT JOIN skill_catalog_entries sce ON sce.org_id=$1 AND sce.skill_id=sk.id
    LEFT JOIN LATERAL (
      SELECT id, manifest, published FROM skill_versions
       WHERE org_id IS NOT DISTINCT FROM sk.org_id AND skill_id=sk.id
       ORDER BY created_at DESC, id DESC LIMIT 1
    ) v ON true
    CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM ai_catalog_publications p
      WHERE p.kind='skill' AND p.entity_id=sk.id AND p.version_id=v.id) AS published) release
   WHERE sk.org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform')
     AND (NULLIF(current_setting('app.current_user_id',true),'') IS NULL
       OR sk.creator_id=current_setting('app.current_user_id',true) OR (v.published AND release.published))
     AND ($4::text IS NULL OR sk.id=$4)
  UNION ALL
  SELECT id, name, 'skill-contract'::text, NULL, false, duty, current_version_id,
         status='已启用', status='已启用', false, NULL
    FROM skill_contracts
   WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND ($4::text IS NULL OR id=$4)`;

// These read-only snapshots keep existing library entries visible, even with a
// newer private draft or a grandfathered version absent from the current offers.
const libraryAgent = `
  SELECT a.id, 'agent'::text AS entity_type, CASE WHEN v.id=a.published_version_id THEN a.name ELSE a.id END AS name,
         CASE WHEN v.id=a.published_version_id THEN a.role ELSE '' END AS description, v.id AS version_id,
         a.org_id=$1 AS own_org, NULL::text AS work_skill_id
    FROM agents a JOIN agent_versions v ON v.agent_id=a.id AND v.id=${ACTIVE_AGENT_VERSION}
   WHERE a.status='enabled' AND v.published_at IS NOT NULL AND (
     (a.publish_state='运行中' AND a.visibility='全组织可用' AND catalog_release_enabled('agent',a.id,v.id))
     OR (ai_catalog_legacy_version_runnable('agent',a.id,v.id) AND EXISTS (
       SELECT 1 FROM capability_listings cl WHERE cl.kind='agent' AND cl.id=a.id
         AND cl.org_id IN ($1,'org-platform') AND cl.scope='org-wide' AND cl.enabled)))`;

const viewerTeam = `(SELECT team_id FROM org_memberships
  WHERE org_id=$1 AND user_id=current_setting('app.current_user_id',true))`;

const librarySkill = `
  (SELECT DISTINCT ON (sk.id) sk.id, 'skill'::text AS entity_type,
         COALESCE(v.manifest->>'catalogName', sk.name) AS name,
         COALESCE(v.manifest->>'description','') AS description, v.id AS version_id,
         sk.org_id=$1 AS own_org, v.manifest#>>'{work,stableId}' AS work_skill_id
    FROM skills sk JOIN skill_versions v ON sk.id=v.skill_id
   WHERE sk.status='enabled' AND v.published AND
      (ai_catalog_legacy_version_runnable('skill',sk.id,v.id) OR
       (catalog_release_enabled('skill',sk.id,v.id) AND
         (v.org_id=$1 OR v.manifest->'work' IS NULL OR ai_catalog_work_skill_is_verified(sk.id,v.id,v.content_digest))))
   ORDER BY sk.id,v.created_at DESC,v.id DESC)
  UNION ALL
  SELECT c.id, 'skill-contract'::text, c.name, c.duty, v.id, c.org_id=$1, NULL
    FROM skill_contracts c JOIN skill_contract_versions v
      ON v.id=c.current_version_id AND v.skill_id=c.id AND v.org_id IS NOT DISTINCT FROM c.org_id
   WHERE (c.org_id=$1 OR c.org_id IS NULL) AND c.status='已启用' AND NOT c.archived AND v.state='已生效'
     AND (c.visibility='org-wide' OR (c.visibility='team-only' AND c.owner_team_id=${viewerTeam}))`;

function catalogEntrySql(kind: "agent" | "skill", organization: boolean, drafts: boolean) {
  const local = kind === "agent" ? localAgent : localSkill;
  // An operator may manage ownerless built-ins, but did not create them.
  const creator = kind === 'agent' ? "created_by_me" : "authored_by_me";
  const draft = `${creator} AND (has_draft OR (NOT published AND
    (review_status IS NULL OR review_status->>'status'='rejected')))`;
  if (!organization) {
    return `SELECT * FROM (${local}) entries WHERE ($5::text IS NULL OR entity_type=$5)
      ${drafts ? "AND " + draft : ""}
      ORDER BY id, entity_type LIMIT $2 OFFSET $3`;
  }
  // One identity can be authored here, in use here, and offered by the
  // platform. Preserve all applicable actions but only count and page it once.
  return `WITH local_entries AS (SELECT *, (${draft}) AS mine FROM (${local}) entries),
    offers AS (SELECT entity_id AS id, $6::text AS entity_type, version_id, name,
      description, work_skill_id, enabled, tenant_enabled, tenant_disabled FROM (${latestOffersSql("$6")}) latest),
    library AS (${kind === "agent" ? libraryAgent : librarySkill}),
    catalog AS (
      SELECT id, entity_type, l AS local_entry, o AS offer, b AS snapshot, l.mine,
             o.enabled IS FALSE AS can_enable,
             b.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM capability_listings cl
               WHERE cl.org_id=$1 AND cl.kind=$6 AND cl.id=b.id AND NOT cl.enabled) AS available
        FROM local_entries l FULL JOIN offers o USING (id,entity_type)
             FULL JOIN library b USING (id,entity_type)
       WHERE ($5::text IS NULL OR entity_type=$5)
         AND NOT EXISTS (SELECT 1 FROM capability_listings cl
           WHERE cl.org_id=$1 AND cl.kind=$6 AND cl.id=COALESCE(l.id,o.id,b.id)
             AND cl.scope='team-only' AND (cl.owner_team_id IS NULL OR cl.owner_team_id IS DISTINCT FROM ${viewerTeam}))
    )
    SELECT to_jsonb(local_entry) AS local_entry, to_jsonb(offer) AS offer,
           to_jsonb(snapshot) AS snapshot, available,
           EXISTS (SELECT 1 FROM ai_catalog_enablements e WHERE e.org_id=$1 AND e.kind=$6
             AND e.origin_id=catalog.id AND e.origin_version_id=(catalog.snapshot).version_id) AS pinned
      FROM catalog
     WHERE ($7='all' AND (available OR (local_entry).id IS NOT NULL OR (offer).id IS NOT NULL))
        OR ($7='library' AND available) OR ($7='drafts' AND mine) OR ($7='public' AND can_enable)
     ORDER BY id, entity_type LIMIT $2 OFFSET $3`;
}

export async function catalogEntries(
  s: TenantSession,
  orgId: string,
  kind: z.infer<typeof Kind>,
  limit: number,
  offset: number,
  id?: string,
  entityType?: "agent" | "skill" | "skill-contract",
  view?: z.infer<typeof OrganizationList>["view"],
) {
  // A view is supplied only by the authorized list routes. Never expand
  // definition/detail reads or a platform operator's tenant-specific lookup.
  const organization = orgId !== PLATFORM_CATALOG_ORG_ID && view !== undefined;
  type Row = Record<string, unknown>;
  const result = await s.query<Row & {
    local_entry?: Row;
    offer?: Row;
    snapshot?: Row;
  }>(
    catalogEntrySql(kind, organization, view === "drafts"),
    [orgId, limit, offset, id ?? null, entityType ?? null, ...(organization ? [kind, view] : [])],
  );
  return result.rows.map((item) => {
    const r = item.local_entry ?? item.offer ?? item.snapshot ?? item;
    const publicSource = organization && !item.local_entry && (item.offer || !item.snapshot?.own_org);
    const entryOrg = orgId === PLATFORM_CATALOG_ORG_ID || publicSource ? null : orgId;
    const libraryOnly = organization && !item.local_entry && !item.offer;
    const workSkillId = WorkSkillStableId.safeParse(r.work_skill_id);
    return Entry.parse({
      orgId: entryOrg,
      id: r.id,
      kind,
      entityType: r.entity_type ?? kind,
      name: r.name,
      description: r.description ?? "",
      ...(workSkillId.success ? { workSkillId: workSkillId.data } : {}),
      avatarUrl: null,
      avatarKey:
        typeof r.avatar === "object" && r.avatar !== null && "key" in r.avatar
          ? String(r.avatar.key)
          : null,
      versionId: r.version_id ?? null,
      scope: entryOrg === null ? "public" : "organization",
      ...(organization && { organizationAvailable: item.available }),
      ...(libraryOnly && { libraryOnly: true, tenantEnabled: item.pinned === true }),
      ...(item.offer && { tenantEnabled: item.offer.tenant_enabled, tenantDisabled: item.offer.tenant_disabled }),
      ...(item.local_entry && item.offer && {
        offer: {
          versionId: item.offer.version_id,
          enabled: item.offer.enabled,
          tenantEnabled: item.offer.tenant_enabled,
        },
      }),
      published: (organization && !item.local_entry) || r.published === true,
      hasDraft:
        r.has_draft === true ||
        (r.entity_type === "skill" && r.published === false),
      ...(r.review_status &&
      typeof r.review_status === "object" &&
      "status" in r.review_status
        ? { reviewStatus: r.review_status.status, reviewAudit: r.review_status }
        : {}),
      authoredByMe: r.authored_by_me === true,
      enabled: libraryOnly || r.enabled === true,
    });
  });
}
export async function catalogWrite(
  s: TenantSession,
  orgId: string,
  actorId: string,
  body: z.infer<typeof Write>,
  id?: string,
) {
  return body.kind === "agent"
    ? id
      ? updateCatalogAgent(s, orgId, id, body.input)
      : createCatalogAgent(s, orgId, actorId, body.input)
    : id
      ? appendCatalogSkillDraft(s, orgId, actorId, id, body.input)
      : createCatalogSkill(s, orgId, actorId, body.input);
}
export async function catalogPublish(
  s: TenantSession,
  orgId: string,
  actorId: string,
  kind: z.infer<typeof Kind>,
  id: string,
) {
  if (kind === "agent") return publishCatalogAgent(s, orgId, actorId, id);
  const v = (
    await s.query<{ id: string }>(
      "SELECT id FROM skill_versions WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND skill_id=$2 ORDER BY created_at DESC,id DESC LIMIT 1",
      [orgId, id],
    )
  ).rows[0];
  if (!v) throw new Error("CATALOG_NOT_FOUND");
  await publishCatalogSkill(s, orgId, id, v.id);
  return { id, versionId: v.id };
}
export async function catalogDisable(
  s: TenantSession,
  orgId: string,
  kind: z.infer<typeof Kind>,
  id: string,
) {
  return kind === "agent"
    ? disableCatalogAgent(s, orgId, id)
    : disableCatalogSkill(s, orgId, id);
}
export async function catalogTargetExists(s: TenantSession, orgId: string) {
  return (
    (
      await s.query(
        "SELECT id FROM organizations WHERE id=$1 AND kind IN ('organization','platform')",
        [orgId],
      )
    ).rows.length > 0
  );
}
export async function catalogAudit(
  s: TenantSession,
  orgId: string,
  actor: string,
  action: string,
  kind: string,
  id: string,
) {
  await s.query(
    "INSERT INTO ai_catalog_changes(org_id,actor_id,action,kind,entity_id) VALUES($1,$2,$3,$4,$5)",
    [orgId, actor, action, kind, id],
  );
}
export {
  catalogMarkManaged,
  catalogMarkPublished,
} from "./catalog-publication-ledger";
export async function catalogPublications(
  s: TenantSession,
  kind: string,
  limit: number,
  offset: number,
) {
  return (
    await s.query<{
      entity_id: string;
      version_id: string;
      name: string;
      description: string;
      work_skill_id: string | null;
      enabled: boolean;
      tenant_enabled: boolean;
      tenant_disabled: boolean;
    }>(
      `${latestOffersSql("$1")} ORDER BY published_at DESC,entity_id,version_id LIMIT $2 OFFSET $3`,
      [kind, limit, offset],
    )
  ).rows;
}
export async function catalogPublicationExists(
  s: TenantSession,
  kind: string,
  id: string,
  version: string,
) {
  return (
    (
      await s.query(
        "SELECT 1 FROM (SELECT version_id FROM ai_catalog_offers($1) WHERE available AND entity_id=$2 ORDER BY published_at DESC,version_id DESC LIMIT CASE WHEN $1='skill' THEN NULL ELSE 1 END) latest WHERE version_id=$3",
        [kind, id, version],
      )
    ).rows.length > 0
  );
}
/** Check after staging the Agent entitlement so its frozen pins are readable under consumer RLS. */
export async function catalogMissingAgentSkills(
  s: TenantSession,
  id: string,
  version: string,
) {
  const result = await s.query<{
    missing: { id: string; versionId: string; name: string }[];
    unsatisfied: boolean;
  }>(
    `SELECT EXISTS(SELECT 1 FROM unnest(v.skill_version_ids) AS pin(id)
         WHERE NOT EXISTS(SELECT 1 FROM skill_versions sv JOIN skills sk ON sk.id=sv.skill_id
           WHERE sv.id=pin.id AND sv.published AND sk.status='enabled'
             AND catalog_release_enabled('skill',sv.skill_id,sv.id))) AS unsatisfied,
       coalesce((SELECT jsonb_agg(jsonb_build_object('id',offer.entity_id,'versionId',offer.version_id,'name',offer.name))
         FROM ai_catalog_offers('skill') offer
         WHERE offer.available AND offer.version_id=ANY(v.skill_version_ids)
           AND NOT catalog_release_enabled('skill',offer.entity_id,offer.version_id)), '[]'::jsonb) AS missing
     FROM agent_versions v WHERE v.id=$2 AND v.agent_id=$1`,
    [id, version],
  );
  return result.rows[0] ?? { unsatisfied: true, missing: [] };
}
export async function catalogLockOrganization(s: TenantSession, orgId: string) {
  await s.query("SELECT id FROM organizations WHERE id=$1 FOR UPDATE", [orgId]);
}
/** Idempotent bootstrap for a server-selected chat or AIDT Agent release. */
export async function catalogEnsureRequiredAgent(
  s: TenantSession, orgId: string, agentId: string, version: string, actor: string,
) {
  await catalogLockOrganization(s, orgId);
  // An earlier receipt preserves the administrator's subsequent disable or upgrade.
  const previous = await s.query(
    "SELECT 1 FROM ai_catalog_enablement_receipts WHERE org_id=$1 AND kind='agent' AND origin_id=$2 LIMIT 1",
    [orgId,agentId],
  );
  if (previous.rows.length || !await catalogPublicationExists(s,"agent",agentId,version)) return;
  await catalogRecordEnablement(s,orgId,"agent",agentId,version,agentId,version,actor,randomUUID());
  if ((await catalogMissingAgentSkills(s,agentId,version)).unsatisfied) {
    throw new Error("CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION");
  }
}
export async function catalogFindEnablement(
  s: TenantSession,
  orgId: string,
  key: string,
  kind: string,
  id: string,
  version: string,
) {
  return (
    (
      await s.query<{
        kind: string;
        local_id: string;
        local_version_id: string;
        origin_id: string;
        origin_version_id: string;
      }>(
        "SELECT * FROM ai_catalog_enablements WHERE org_id=$1 AND (idempotency_key=$2 OR (kind=$3 AND origin_id=$4 AND origin_version_id=$5))",
        [orgId, key, kind, id, version],
      )
    ).rows[0] ?? null
  );
}
export async function catalogClearEnablement(
  s: TenantSession,
  orgId: string,
  kind: string,
  id: string,
) {
  const result = await s.query(
    "DELETE FROM ai_catalog_enablements WHERE org_id=$1 AND kind=$2 AND origin_id=$3 RETURNING origin_id",
    [orgId, kind, id],
  );
  return result.rows.length > 0;
}
export async function catalogRecordEnablement(
  s: TenantSession,
  orgId: string,
  kind: string,
  origin: string,
  originVersion: string,
  id: string,
  version: string,
  actor: string,
  key: string,
) {
  const params = [orgId, kind, origin, originVersion, id, version, actor, key];
  await s.query(
    "INSERT INTO ai_catalog_enablement_receipts(org_id,kind,origin_id,origin_version_id,local_id,local_version_id,enabled_by,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    params,
  );
  await s.query(
    "INSERT INTO ai_catalog_enablements(org_id,kind,origin_id,origin_version_id,local_id,local_version_id,enabled_by,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(org_id,kind,origin_id,origin_version_id) DO NOTHING",
    params,
  );
}
export async function catalogDefinition(
  s: TenantSession,
  orgId: string,
  row: z.infer<typeof Entry>,
) {
  if (row.kind === "agent") {
    const pending = (
      await s.query<{ input: unknown }>(
        "SELECT input FROM ai_catalog_agent_drafts WHERE org_id=$1 AND agent_id=$2",
        [orgId, row.id],
      )
    ).rows[0];
    if (pending)
      return { kind: "agent" as const, input: AgentWrite.parse(pending.input) };
    const r = (
      await s.query<{ instructions: string; model_id: string | null }>(
        "SELECT instructions,model_id FROM agents WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND id=$2",
        [orgId, row.id],
      )
    ).rows[0];
    return {
      kind: "agent" as const,
      input: {
        name: row.name,
        description: row.description,
        instructions: r?.instructions ?? "",
        modelId: r?.model_id ?? null,
      },
    };
  }
  if (row.entityType === "skill-contract") {
    const legacy = (
      await s.query<{
        name: string;
        duty: string;
        source: string;
        status: string;
        current_version_id: string | null;
        model_ref: string | null;
        version_state: string | null;
        prompt_template: string | null;
        input_schema: string | null;
        output_schema: string | null;
        data_scope: string[] | null;
        reads_raw_transcript: boolean | null;
        fallback_declaration: string | null;
      }>(
        `SELECT sk.name,sk.duty,sk.source,sk.status,v.id AS current_version_id,v.model_ref,v.state AS version_state,v.prompt_template,v.input_schema,v.output_schema,v.data_scope,v.reads_raw_transcript,v.fallback_declaration FROM skill_contracts sk LEFT JOIN LATERAL (SELECT * FROM skill_contract_versions WHERE org_id IS NOT DISTINCT FROM sk.org_id AND skill_id=sk.id ORDER BY (id=sk.current_version_id) DESC NULLS LAST,version_number DESC LIMIT 1) v ON true WHERE sk.org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND sk.id=$2`,
        [orgId, row.id],
      )
    ).rows[0];
    if (!legacy) throw new Error("CATALOG_NOT_FOUND");
    return {
      kind: "skill-contract" as const,
      input: {
        name: legacy.name,
        description: legacy.duty,
        source: legacy.source,
        status: legacy.status,
        versionId: legacy.current_version_id,
        modelRef: legacy.model_ref,
        versionState: legacy.version_state,
        declaration:
          legacy.prompt_template === null
            ? null
            : {
                promptTemplate: legacy.prompt_template,
                inputSchema: legacy.input_schema!,
                outputSchema: legacy.output_schema!,
                dataScope: legacy.data_scope!,
                readsRawTranscript: legacy.reads_raw_transcript!,
                fallbackDeclaration: legacy.fallback_declaration!,
              },
      },
    };
  }
  const r = (
    await s.query<{ stable_name: string; content: Buffer }>(
      `SELECT sk.stable_name,f.content FROM skills sk LEFT JOIN skill_catalog_entries sce ON sce.org_id=$1 AND sce.skill_id=sk.id LEFT JOIN LATERAL (SELECT id FROM skill_versions WHERE org_id IS NOT DISTINCT FROM sk.org_id AND skill_id=sk.id ORDER BY created_at DESC,id DESC LIMIT 1) v ON true LEFT JOIN skill_version_files f ON f.org_id IS NOT DISTINCT FROM sk.org_id AND f.version_id=v.id AND f.path='SKILL.md' WHERE sk.org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND sk.id=$2`,
      [orgId, row.id],
    )
  ).rows[0];
  return {
    kind: "skill" as const,
    input: {
      name: row.name,
      description: row.description,
      stableName: r?.stable_name ?? "",
      content: r?.content?.toString("utf8") ?? "",
    },
  };
}
export async function catalogIdempotency(
  s: TenantSession,
  orgId: string,
  key: string,
) {
  return (
    (
      await s.query<{
        kind: string;
        origin_id: string;
        origin_version_id: string;
        local_id: string;
        local_version_id: string;
      }>(
        "SELECT kind,origin_id,origin_version_id,local_id,local_version_id FROM ai_catalog_enablement_receipts WHERE org_id=$1 AND idempotency_key=$2",
        [orgId, key],
      )
    ).rows[0] ?? null
  );
}

import { WorkSkillStableId } from "@repo/contracts/work-skill-meta";
import { PUBLISHED_AGENT_IN_SCOPE, PUBLISHED_AGENT_ENABLED, PUBLISHED_AGENT_VERSION_MATCH } from "../agent/published-agent-sql";
/**
 * PostgreSQL implementation of `CapabilityRepository`.
 *
 * Every query runs through `withTenant`, so RLS is the first line and the `org_id`
 * predicates are the second.
 *
 * ## Why nothing here returns a plain row
 *
 * `capability_listings` carries tenant data with a per-row visibility scope, so it is a
 * table `lint-permission-paths` requires to be read behind the guard -- and rightly: the
 * admin console is the second-largest read surface in the product, and a repository handing
 * back raw rows makes forgetting to judge them an omission instead of a type error.
 *
 * The scope facts come back OUTSIDE the guard, because they are what the decision is made
 * FROM. Putting them inside would make the decision need the payload it is deciding about.
 *
 * ## Ids are minted here
 *
 * `cap-<uuid>`, never supplied by a caller. The prefix is for the same reason
 * `UuidIdFactory` uses one: these ids appear in `provenance_events.target_id`, where a bare
 * uuid tells a reader nothing about what it names.
 */
import { randomUUID } from "node:crypto";
import type { DatabasePort } from "../../application/ports/database.port";
import type {
  CapabilityInsert,
  CapabilityPatch,
  CapabilityRepository,
  GuardedCapability,
} from "../../application/identity/capability-ports";
import { guard } from "../../application/security/permission-filter";
import type { CapabilityKind, CapabilityListing } from "../../domain/identity/capability-listing";
import type { VisibilityScope } from "../../domain/identity/roles";
import { PLATFORM_ORG_ID } from "../../domain/org-id";
import type { OrgId } from "../../domain/org-id";

interface Row {
  id: string;
  org_id: string;
  kind: string;
  name: string;
  scope: string;
  owner_team_id: string | null;
  enabled: boolean;
  endpoint: string | null;
  /** #619 */
  abbr: string | null;
  duty: string | null;
  task_description?: string | null;
  work_skill_id?: string | null;
  /** #2514：只有 `LISTING_WITH_ORCHESTRATION` 的读路径会带上；写路径的 RETURNING 没有。 */
  agent_available?: boolean | null;
  skill_orchestration?: "all-enabled" | "curated" | null;
}

const COLUMNS = "id, org_id, kind, name, scope, owner_team_id, enabled, endpoint, abbr, duty";
/**
 * #2514 —— 读路径把 agent 的 skill 加载规则一并投影出来（契约 `CapabilityListing.
 * skillOrchestration`）：已发布版本钉了 skill ⇒ `curated`，没钉 ⇒ `all-enabled`，
 * 不是 agent / 读不到已发布版本 ⇒ null。规则本身只在 `message-roundtrip.ts` 的
 * `resolveRunSkillVersionIds` 实现，这里只是把「它会走哪条」告诉目录的读者。
 */
const LISTING_WITH_ORCHESTRATION = `
  WITH listings AS (
    SELECT ${COLUMNS} FROM capability_listings
    UNION ALL
    SELECT a.id, '${PLATFORM_ORG_ID}', 'agent', a.name, 'org-wide', NULL, true,
           NULL, a.initials, a.role
      FROM agents a
     WHERE a.org_id IS NULL AND a.status='enabled' AND a.visibility='全组织可用'
       AND a.publish_state='运行中'
       AND EXISTS (SELECT 1 FROM ai_catalog_publications p WHERE p.kind='agent'
         AND p.entity_id=a.id AND p.version_id=a.published_version_id)
       AND NOT EXISTS (SELECT 1 FROM capability_listings cl WHERE cl.id=a.id)
    UNION ALL
    SELECT sc.id, '${PLATFORM_ORG_ID}', 'skill', sc.name, 'org-wide', NULL, true,
           NULL, NULL, sc.duty
      FROM skill_contracts sc
     WHERE sc.org_id IS NULL AND sc.status='已启用' AND sc.visibility='org-wide'
       AND EXISTS (SELECT 1 FROM ai_catalog_publications p WHERE p.kind='skill-contract'
         AND p.entity_id=sc.id AND p.version_id=sc.current_version_id)
       AND NOT EXISTS (SELECT 1 FROM capability_listings cl WHERE cl.id=sc.id)
    UNION ALL
    SELECT sk.id, '${PLATFORM_ORG_ID}', 'skill', sk.name, 'org-wide', NULL, true,
           NULL, NULL, NULL
      FROM skills sk
     WHERE sk.org_id IS NULL AND sk.status = 'enabled'
       AND EXISTS (
         SELECT 1 FROM ai_catalog_managed m WHERE m.kind = 'skill' AND m.entity_id = sk.id
       )
       AND EXISTS (
         SELECT 1 FROM skill_versions v
         JOIN ai_catalog_publications p ON p.kind = 'skill' AND p.entity_id = sk.id AND p.version_id = v.id
         WHERE v.org_id IS NULL AND v.skill_id = sk.id AND v.published
       )
       AND NOT EXISTS (SELECT 1 FROM capability_listings cl WHERE cl.id = sk.id)
  )
  SELECT cl.id, cl.org_id, cl.kind, cl.name, cl.scope, cl.owner_team_id,
         (cl.enabled AND (cl.kind <> 'skill' OR sv.id IS NOT NULL OR NOT EXISTS (
           SELECT 1 FROM skills sk WHERE sk.id=cl.id
         ))) AS enabled,
         cl.endpoint, cl.abbr, cl.duty,
         CASE WHEN cl.kind = 'skill' THEN COALESCE(
           NULLIF(btrim(sv.manifest->>'description'), ''),
           (SELECT sc.duty FROM skill_contracts sc
             WHERE sc.org_id IS NULL AND sc.id = cl.id
               AND sc.visibility = cl.scope
               AND sc.owner_team_id IS NOT DISTINCT FROM cl.owner_team_id)
         ) END AS task_description,
         COALESCE(sce.stable_id, CASE WHEN cl.org_id = '${PLATFORM_ORG_ID}' THEN sv.manifest#>>'{work,stableId}' END) AS work_skill_id,
         CASE WHEN cl.kind = 'agent' THEN a.id IS NOT NULL AND v.id IS NOT NULL END AS agent_available,
         CASE
           WHEN cl.kind <> 'agent' OR v.id IS NULL THEN NULL
           WHEN cardinality(v.skill_version_ids) > 0 THEN 'curated'
           ELSE 'all-enabled'
         END AS skill_orchestration
    FROM listings cl
    LEFT JOIN LATERAL (
      SELECT ver.manifest, ver.id FROM skill_versions ver
       WHERE ver.org_id IS NULL AND ver.skill_id = cl.id AND ver.published
         AND (ai_catalog_legacy_version_runnable('skill',cl.id,ver.id) OR EXISTS (
           SELECT 1 FROM ai_catalog_publications pub
            WHERE pub.kind='skill' AND pub.entity_id=cl.id AND pub.version_id=ver.id
              AND (ver.manifest->'work' IS NULL OR ai_catalog_work_skill_is_verified(cl.id,ver.id,ver.content_digest))
         ))
       ORDER BY created_at DESC, id DESC LIMIT 1
    ) sv ON cl.kind = 'skill'
    LEFT JOIN skill_catalog_entries sce ON cl.kind = 'skill' AND sce.org_id = cl.org_id AND sce.skill_id = cl.id
    LEFT JOIN agents a ON a.id = cl.id AND a.org_id IS NULL AND ${PUBLISHED_AGENT_ENABLED}
    LEFT JOIN agent_versions v ON ${PUBLISHED_AGENT_VERSION_MATCH} AND ${PUBLISHED_AGENT_IN_SCOPE}`;

function toGuarded(row: Row): GuardedCapability {
  const workSkillId = WorkSkillStableId.safeParse(row.work_skill_id);
  const listing: CapabilityListing = {
    id: row.id,
    orgId: row.org_id,
    kind: row.kind as CapabilityKind,
    name: row.name,
    scope: row.scope as VisibilityScope,
    enabled: row.enabled,
    agentAvailable: row.agent_available ?? null,
    endpoint: row.endpoint,
    // #619: null for every kind but agent; the CHECK constraint guarantees non-null here
    // for a `kind='agent'` row, so this is a straight passthrough, not a default.
    abbr: row.abbr,
    duty: row.duty,
    ...(row.task_description != null ? { taskDescription: row.task_description } : {}),
    ...(workSkillId.success ? { workSkillId: workSkillId.data } : {}),
    // Read-side availability never rewrites the administrator's saved enabled flag.
    disabledReason: row.enabled && row.agent_available === false
      ? "该 Agent 尚无可用的已发布版本，请联系管理员。" : null,
    skillOrchestration: row.skill_orchestration ?? null,
  };
  return {
    facts: {
      id: row.id,
      scope: row.scope as VisibilityScope,
      ownerTeamId: row.owner_team_id,
      endpoint: row.endpoint,
    },
    listing: guard({ kind: "capability", id: row.id }, listing),
  };
}

export class PgCapabilityRepository implements CapabilityRepository {
  constructor(private readonly db: DatabasePort) {}

  /**
   * design-delta `platform-owned-skills` -- every read here also matches rows owned by
   * `PLATFORM_ORG_ID` (the four official Skills' `capability_listings` row), not just the
   * caller's own org. RLS's `capability_listings_platform_read` policy is what actually
   * permits reading them; this `OR` is what makes them show up in results instead of just
   * being technically-readable-but-never-queried. The policy also admits active
   * catalog releases and continues to enforce tenant-only writes.
   */
  async listByKind(orgId: OrgId, kind: CapabilityKind): Promise<readonly GuardedCapability[]> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<Row>(
        `${LISTING_WITH_ORCHESTRATION}
          WHERE (cl.org_id = $1 OR cl.org_id = $3) AND cl.kind = $2
          ORDER BY cl.name`,
        [orgId, kind, PLATFORM_ORG_ID],
      );
      return r.rows.map(toGuarded);
    });
  }

  async listAll(orgId: OrgId): Promise<readonly GuardedCapability[]> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<Row>(
        `${LISTING_WITH_ORCHESTRATION}
          WHERE cl.org_id = $1 OR cl.org_id = $2
          ORDER BY cl.kind, cl.name`,
        [orgId, PLATFORM_ORG_ID],
      );
      return r.rows.map(toGuarded);
    });
  }

  async findById(orgId: OrgId, id: string): Promise<GuardedCapability | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<Row>(
        `${LISTING_WITH_ORCHESTRATION}
          WHERE (cl.org_id = $1 OR cl.org_id = $3) AND cl.id = $2`,
        [orgId, id, PLATFORM_ORG_ID],
      );
      const row = r.rows[0];
      return row ? toGuarded(row) : null;
    });
  }

  async insert(orgId: OrgId, input: CapabilityInsert): Promise<GuardedCapability> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<Row>(
        `INSERT INTO capability_listings
           (id, org_id, kind, name, scope, owner_team_id, endpoint, abbr, duty)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING ${COLUMNS}`,
        [
          `cap-${randomUUID()}`, orgId, input.kind, input.name, input.scope,
          input.ownerTeamId, input.endpoint, input.abbr, input.duty,
        ],
      );
      const row = r.rows[0];
      // An INSERT ... RETURNING with no row means the write did not happen; handing back a
      // fabricated listing would tell the admin their configuration was saved.
      if (!row) throw new Error("capability insert returned no row");
      return toGuarded(row);
    });
  }

  async update(orgId: OrgId, id: string, patch: CapabilityPatch): Promise<GuardedCapability | null> {
    return this.db.withTenant(orgId, async (s) => {
      // COALESCE on the parameter, so an absent field keeps its stored value. Building the
      // SET clause from whichever keys are present would put caller-supplied strings into
      // SQL text, which is the one thing this file must never do.
      //
      // ⚠ Consequence, stated rather than hidden: `ownerTeamId: null` cannot be told apart
      // from "not supplied" through this path, so a team-only capability cannot be widened to
      // org-wide by nulling the team alone -- it is done by setting `scope: "org-wide"`, and
      // the CHECK constraint then requires the team to go with it.
      const r = await s.query<Row>(
        `UPDATE capability_listings
            SET name          = COALESCE($3, name),
                scope         = COALESCE($4, scope),
                owner_team_id = CASE WHEN COALESCE($4, scope) = 'org-wide' THEN NULL
                                     ELSE COALESCE($5, owner_team_id) END,
                endpoint      = COALESCE($6, endpoint)
          WHERE org_id = $1 AND id = $2
        RETURNING ${COLUMNS}`,
        [orgId, id, patch.name ?? null, patch.scope ?? null, patch.ownerTeamId ?? null, patch.endpoint ?? null],
      );
      const row = r.rows[0];
      return row ? toGuarded(row) : null;
    });
  }

  /**
   * ⚠ 2026-09-03 补——「停用」对模型 A（wave2：`skills`/`skill_versions`）的 skill
   * 此前只是好看的假动作。目录页「停用」调的就是这个方法，它此前只翻
   * `capability_listings.enabled`；但挂载判定（`loadMountableRow`）与目录合并读
   * （`listAll`，`GET /skills` 的一半）走的是完全不同的一张表、认的是
   * `skills.status = 'enabled'`，从 URL/starter-pack 导入落库那一刻起就再也没人
   * 改过它。结果是：管理员点了「停用」，目录页上这一行确实变灰了，但这个 skill
   * 在 chat 的 `#` 挂载里原样能挂、能执行——「停用」这个词对模型 A 的行是假的。
   *
   * 修法：`capability_listings.id` 对 `kind === 'skill'` 的 wave2 行，就是同一个
   * `skills.id`（URL 导入 `pg-skill-url-import-repository.ts`/starter-pack 导入
   * `pg-skill-starter-import-repository.ts` 落库时用的同一个 id，不是巧合）——
   * 在同一次调用里把两张表一起写。对模型 B（`skill_contracts`，没有对应的
   * `skills` 行）或其它 kind（agent/model/…），下面这条 `UPDATE skills` 天然匹配
   * 不到任何行（各自的 id 命名空间不重叠），是安全的空操作，不需要按 kind 分支。
   *
   * 通用能力停用流程调用此方法时传入 `false`。这里按传入值同步
   * `capability_listings.enabled` 和对应的 `skills.status`。
   */
  async setEnabled(orgId: OrgId, id: string, enabled: boolean): Promise<GuardedCapability | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<Row>(
        `UPDATE capability_listings SET enabled = $3
          WHERE org_id = $1 AND id = $2
        RETURNING ${COLUMNS}`,
        [orgId, id, enabled],
      );
      const row = r.rows[0];
      if (row === undefined) return null;
      if (row.kind === "skill") {
        await s.query(
          `UPDATE skills SET status = $3, updated_at = now() WHERE org_id = $1 AND id = $2`,
          [orgId, id, enabled ? "enabled" : "disabled"],
        );
      }
      return toGuarded(row);
    });
  }
}

/**
 * PB14（issue #8961，M2 · P0）—— `PersonalProjectEvidencePort` 的 Postgres 实现。
 *
 * 逐项目读取指定 `projectId` 的项目记忆（`scope_kind = 'project'`）与该项目全员公开对话记忆
 * （`scope_kind = 'chat_session'` 且 `chat_threads.visibility_scope = 'plenary' AND NOT archived`），
 * 以及对应的实体、活跃关系边与证据锚点（支持与反证锚点均保留，供领域层在本人视图中合并对照）。
 *
 * 返回值统一经 `guard({ kind: "project", id: projectId }, slice)` 包装，由应用层持
 * `authorizeProjectViewer` 决策调用 `discloseDecided` 解包，满足 `lint-permission-paths` 零豁免。
 */
import type { contextPack as CP, knowledgeGraph as KG } from "@repo/contracts";
import type { z } from "zod";
import type { PersonalProjectEvidencePort } from "../../application/knowledge-graph/compare-personal-project-evidence";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import { guard, type Guarded } from "../../application/security/permission-filter";
import type {
  ProjectEvidenceSlice,
  ProjectEvidenceSliceClaim,
  ProjectEvidenceSliceEdge,
  ProjectEvidenceSliceObject,
} from "../../domain/knowledge-graph/personal-project-evidence";
import type { OrgId } from "../../domain/org-id";

type RetrievalChannel = z.infer<typeof CP.RetrievalChannel>;

interface ClaimRow {
  readonly id: string;
  readonly scope_kind: "project" | "chat_session";
  readonly scope_id: string;
  readonly origin_thread_id: string | null;
  readonly claim_kind: KG.KgClaimKind | null;
  readonly statement: string;
  readonly status: z.infer<typeof CP.ClaimStatus>;
  readonly said_at: Date | null;
  readonly created_at: Date;
  readonly due_at: Date | null;
  readonly valid_from: Date | null;
  readonly valid_to: Date | null;
  readonly todo_state: KG.KgTodoStatus | null;
  readonly derived_from: string | null;
  readonly about_ids: string[];
  readonly basis: string;
}

interface AnchorRow {
  readonly claim_id: string;
  readonly segment_id: string;
  readonly stance: KG.KgEvidenceAnchor["stance"];
  readonly source_kind: KG.KgEvidenceAnchor["sourceKind"];
  readonly source_ref: string;
  readonly evidence_id: string | null;
  readonly excerpt: string;
  readonly locator: Record<string, unknown> | null;
  readonly revoked: boolean;
}

function normalizeLocator(
  locator: AnchorRow["locator"],
): KG.KgEvidenceAnchor["locator"] {
  const rawPage = locator?.page;
  const page =
    typeof rawPage === "string" && /^\d+$/.test(rawPage)
      ? Number(rawPage)
      : rawPage;
  const startMs = locator?.startMs;
  const out: NonNullable<KG.KgEvidenceAnchor["locator"]> = {};
  if (typeof page === "number" && Number.isSafeInteger(page) && page > 0) {
    out.page = page;
  }
  if (typeof startMs === "number" && Number.isSafeInteger(startMs) && startMs >= 0) {
    out.startMs = startMs;
  }
  return Object.keys(out).length === 0 ? null : out;
}

async function detectDegradedChannels(
  s: TenantSession,
  orgId: OrgId,
): Promise<readonly RetrievalChannel[]> {
  const degraded: RetrievalChannel[] = [];
  await s.query("SAVEPOINT pb14_graph_probe");
  try {
    await s.query("SELECT * FROM kg_graph_neighbors('{}'::text[]) LIMIT 1");
    await s.query("RELEASE SAVEPOINT pb14_graph_probe");
  } catch {
    await s.query("ROLLBACK TO SAVEPOINT pb14_graph_probe");
    await s.query("RELEASE SAVEPOINT pb14_graph_probe");
    degraded.push("graph");
  }
  const emb = await s.query<{ n: string }>(
    "SELECT count(*) AS n FROM embedding_models",
  );
  if (Number(emb.rows[0]?.n ?? "0") === 0) {
    degraded.push("vector");
  }
  return orgId ? degraded : degraded;
}

export class PgPersonalProjectEvidence implements PersonalProjectEvidencePort {
  constructor(private readonly db: DatabasePort) {}

  async readProjectSlice(
    orgId: OrgId,
    userId: string,
    projectId: string,
  ): Promise<Guarded<ProjectEvidenceSlice>> {
    const slice = await this.db.withTenant(orgId, async (s): Promise<ProjectEvidenceSlice> => {
      await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);

      const claimRows = await s.query<ClaimRow>(
        `WITH plenary_threads AS (
           SELECT id FROM chat_threads
            WHERE org_id = $1 AND project_id = $2 AND visibility_scope = 'plenary' AND NOT archived
         )
         SELECT c.id,
                c.scope_kind,
                c.scope_id,
                CASE
                  WHEN c.scope_kind = 'chat_session' THEN c.scope_id
                  ELSE (
                    SELECT m.thread_id
                      FROM claim_message_evidence e
                      JOIN chat_messages m ON m.id = e.message_id AND m.org_id = e.org_id
                      JOIN plenary_threads pt ON pt.id = m.thread_id
                     WHERE e.org_id = c.org_id AND e.claim_id = c.id AND m.visibility_scope IS NULL
                     ORDER BY m.created_at ASC LIMIT 1
                  )
                END AS origin_thread_id,
                c.claim_kind,
                c.statement,
                c.status,
                coalesce(
                  (SELECT min(m.created_at)
                     FROM claim_message_evidence e
                     JOIN chat_messages m ON m.id = e.message_id AND m.org_id = e.org_id
                    WHERE e.org_id = c.org_id AND e.claim_id = c.id AND e.stance = 'supporting'
                      AND m.visibility_scope IS NULL),
                  c.created_at
                ) AS said_at,
                c.created_at,
                c.due_at,
                c.valid_from,
                c.valid_to,
                c.todo_state,
                (SELECT e.dst_id
                   FROM ontology_edges e
                  WHERE e.org_id = c.org_id AND e.src_kind = 'claim' AND e.src_id = c.id
                    AND e.dst_kind = 'claim' AND e.relation = 'derived_from' AND e.status = 'active'
                  LIMIT 1) AS derived_from,
                ARRAY(
                  SELECT e.dst_id
                    FROM ontology_edges e
                   WHERE e.org_id = c.org_id AND e.src_kind = 'claim' AND e.src_id = c.id
                     AND e.dst_kind = 'object' AND e.relation = 'about' AND e.status = 'active'
                   ORDER BY e.dst_id
                ) AS about_ids,
                kg_claim_basis(c.statement) AS basis
           FROM claims c
          WHERE c.org_id = $1
            AND c.revoked_at IS NULL
            AND c.status <> 'superseded'
            AND (
              (c.scope_kind = 'project' AND c.scope_id = $2)
              OR (c.scope_kind = 'chat_session' AND c.scope_id IN (SELECT id FROM plenary_threads))
            )
          ORDER BY c.created_at ASC, c.id ASC`,
        [orgId, projectId],
      );

      const claims: ProjectEvidenceSliceClaim[] = claimRows.rows.map((r) => ({
        id: r.id,
        originScope: r.scope_kind,
        originThreadId: r.origin_thread_id,
        kind: r.claim_kind ?? "fact",
        statement: r.statement,
        status: r.status,
        saidAt: r.said_at?.toISOString() ?? null,
        createdAt: r.created_at.toISOString(),
        dueAt: r.due_at?.toISOString() ?? null,
        validFrom: r.valid_from?.toISOString() ?? null,
        validUntil: r.valid_to?.toISOString() ?? null,
        todoStatus: r.todo_state,
        derivedFromClaimId: r.derived_from,
        aboutObjectIds: r.about_ids,
        basis: r.basis,
      }));

      const objectRows = await s.query<{
        id: string;
        object_kind: KG.KgObjectKind;
        name: string;
        aliases: string[];
      }>(
        `WITH plenary_threads AS (
           SELECT id FROM chat_threads
            WHERE org_id = $1 AND project_id = $2 AND visibility_scope = 'plenary' AND NOT archived
         )
         SELECT o.id, o.object_kind, o.name, o.aliases
           FROM ontology_objects o
          WHERE o.org_id = $1
            AND o.merged_into IS NULL
            AND (
              (o.scope_kind = 'project' AND o.scope_id = $2)
              OR (o.scope_kind = 'chat_session' AND o.scope_id IN (SELECT id FROM plenary_threads))
            )
          ORDER BY o.created_at ASC, o.id ASC`,
        [orgId, projectId],
      );

      const objects: ProjectEvidenceSliceObject[] = objectRows.rows.map((o) => ({
        id: o.id,
        kind: o.object_kind,
        name: o.name,
        aliases: o.aliases,
      }));

      const edgeRows = await s.query<{
        src_kind: "object" | "claim";
        src_id: string;
        dst_kind: "object" | "claim";
        dst_id: string;
        relation: KG.KgRelation;
      }>(
        `WITH plenary_threads AS (
           SELECT id FROM chat_threads
            WHERE org_id = $1 AND project_id = $2 AND visibility_scope = 'plenary' AND NOT archived
         )
         SELECT e.src_kind, e.src_id, e.dst_kind, e.dst_id, e.relation
           FROM ontology_edges e
          WHERE e.org_id = $1
            AND e.status = 'active'
            AND e.src_kind IN ('object', 'claim')
            AND e.dst_kind IN ('object', 'claim')
            AND (
              (e.scope_kind = 'project' AND e.scope_id = $2)
              OR (e.scope_kind = 'chat_session' AND e.scope_id IN (SELECT id FROM plenary_threads))
            )
          ORDER BY e.created_at ASC, e.id ASC`,
        [orgId, projectId],
      );

      const edges: ProjectEvidenceSliceEdge[] = edgeRows.rows.map((e) => ({
        srcKind: e.src_kind,
        srcId: e.src_id,
        dstKind: e.dst_kind,
        dstId: e.dst_id,
        relation: e.relation,
      }));

      const claimIds = claims.map((c) => c.id);
      const anchorsByClaimId: Record<string, KG.KgEvidenceAnchor[]> = {};

      if (claimIds.length > 0) {
        const anchorRows = await s.query<AnchorRow>(
          `WITH plenary_threads AS (
             SELECT id FROM chat_threads
              WHERE org_id = $1 AND project_id = $2 AND visibility_scope = 'plenary' AND NOT archived
           ),
           raw_anchors AS (
             SELECT u.claim_id,
                    u.evidence_id AS segment_id,
                    u.stance,
                    p.source_kind,
                    p.source_ref,
                    p.id AS evidence_id,
                    p.excerpt,
                    p.locator,
                    p.revoked,
                    0 AS priority,
                    u.created_at AS linked_at
               FROM claim_project_evidence u
               JOIN project_evidence p
                 ON p.id = u.evidence_id AND p.org_id = u.org_id AND p.project_id = $2
              WHERE u.org_id = $1
                AND u.claim_id = ANY($3::text[])
                AND p.source_kind = 'chat_message'
                AND EXISTS (
                  SELECT 1 FROM chat_messages m
                    JOIN plenary_threads pt ON pt.id = m.thread_id
                   WHERE m.org_id = $1 AND m.id = p.source_ref AND m.visibility_scope IS NULL
                )
             UNION ALL
             SELECT m.claim_id,
                    m.message_id AS segment_id,
                    m.stance,
                    'chat_message'::text AS source_kind,
                    m.message_id AS source_ref,
                    p.id AS evidence_id,
                    coalesce(p.excerpt, m.excerpt, left(cm.body, 280), '') AS excerpt,
                    p.locator,
                    coalesce(p.revoked, false) AS revoked,
                    1 AS priority,
                    m.created_at AS linked_at
               FROM claim_message_evidence m
               JOIN chat_messages cm
                 ON cm.id = m.message_id AND cm.org_id = m.org_id AND cm.visibility_scope IS NULL
               JOIN plenary_threads pt ON pt.id = cm.thread_id
               LEFT JOIN project_evidence p
                 ON p.id = m.evidence_id AND p.org_id = m.org_id AND p.project_id = $2
              WHERE m.org_id = $1
                AND m.claim_id = ANY($3::text[])
           )
           SELECT * FROM raw_anchors
            ORDER BY claim_id, priority, stance DESC, linked_at, segment_id`,
          [orgId, projectId, claimIds],
        );

        const seen = new Set<string>();
        for (const row of anchorRows.rows) {
          const dedupeKey = JSON.stringify([
            row.claim_id,
            row.stance,
            row.source_ref,
            row.evidence_id ?? row.segment_id,
          ]);
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);

          const anchor: KG.KgEvidenceAnchor = {
            segmentId: row.segment_id,
            stance: row.stance,
            sourceKind: row.source_kind,
            sourceRef: row.source_ref,
            ...(row.evidence_id === null ? {} : { evidenceId: row.evidence_id }),
            excerpt: row.revoked ? "" : row.excerpt.slice(0, 280),
            locator: row.revoked ? null : normalizeLocator(row.locator),
            revoked: row.revoked,
          };
          anchorsByClaimId[row.claim_id] = [
            ...(anchorsByClaimId[row.claim_id] ?? []),
            anchor,
          ];
        }
      }

      const degradedChannels = await detectDegradedChannels(s, orgId);

      return {
        claims,
        objects,
        edges,
        anchorsByClaimId,
        degradedChannels,
      };
    });

    return guard({ kind: "project", id: projectId }, slice);
  }
}

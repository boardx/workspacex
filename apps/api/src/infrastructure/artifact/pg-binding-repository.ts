/**
 * PostgreSQL implementation of `BindingRepository`.
 *
 * Every query runs through `withTenant`, so RLS is the first line and the `org_id` predicate
 * is the second.
 *
 * `listForProject` returns `Guarded<BackflowRow>` whose `sources` name the ORIGINATING
 * ARTIFACT, for the same reason `findSegments` does (I-13): a backflow row carries the
 * artifact's title, and a title is content. "You cannot open the team-only interview, but
 * the project list tells you it exists and what it is called" is a smaller version of the
 * laundering UC-0.3 R7 describes, and it is the version nobody notices.
 *
 * The id-level lookups (`findById`, `findByStep`, `artifactExists`,
 * `findVersionIdByNumber`) return plain values rather than `Guarded<T>` on purpose: they
 * carry no content, and what they feed is the DECISION -- the two-layer check in
 * `bindToProjectStep` / `upgradeBinding`. Guarding the inputs to a decision with that same
 * decision is the circularity the identity repository's allowlist entry describes. Nothing
 * they return reaches a response body; only `listForProject`'s payload does, and that one is
 * guarded.
 */
import type { DatabasePort } from "../../application/ports/database.port";
import { guard, type Guarded } from "../../application/security/permission-filter";
import type {
  BackflowRow,
  BindingRepository,
  DeliveryPinWriter,
  NewBinding,
  ReferenceSite,
  StoredBinding,
} from "../../application/artifact/binding-ports";
import type { BindingModeName } from "../../domain/artifact/binding-modes";
import type { CitationAnchor } from "../../domain/artifact/downstream-eligibility";
import type { OrgId } from "../../domain/org-id";
import type {
  AgendaSegmentState,
  ArtifactSource,
  StepGateSegment,
} from "../../domain/project/step-gate";

interface BindingRowShape {
  id: string;
  artifact_id: string;
  project_id: string;
  agenda_segment_id: string;
  mode: string;
  pinned_version_id: string | null;
  created_by: string;
}

const toStored = (r: BindingRowShape): StoredBinding => ({
  id: r.id,
  artifactId: r.artifact_id,
  projectId: r.project_id,
  agendaSegmentId: r.agenda_segment_id,
  mode: r.mode as BindingModeName,
  pinnedVersionId: r.pinned_version_id,
  createdBy: r.created_by,
});

const SELECT_BINDING = `SELECT id, artifact_id, project_id, agenda_segment_id, mode, pinned_version_id, created_by
                          FROM artifact_bindings`;

export class PgBindingRepository implements BindingRepository, DeliveryPinWriter {
  constructor(private readonly db: DatabasePort) {}

  async create(b: NewBinding): Promise<void> {
    await this.db.withTenant(b.orgId, (s) =>
      s.query(
        `INSERT INTO artifact_bindings
           (id, org_id, artifact_id, project_id, agenda_segment_id, mode, pinned_version_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [b.id, b.orgId, b.artifactId, b.projectId, b.agendaSegmentId, b.mode, b.pinnedVersionId, b.createdBy],
      ),
    );
    // No ON CONFLICT. A duplicate (artifact, project, step) means somebody else bound the
    // same product to the same step concurrently, and DO NOTHING would report success for a
    // write that did not happen -- handing back a binding id that names another writer's row,
    // possibly in another mode.
  }

  async findById(orgId: OrgId, bindingId: string): Promise<StoredBinding | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<BindingRowShape>(`${SELECT_BINDING} WHERE org_id = $1 AND id = $2`, [
        orgId,
        bindingId,
      ]);
      return r.rows[0] ? toStored(r.rows[0]) : null;
    });
  }

  async findByStep(
    orgId: OrgId,
    artifactId: string,
    projectId: string,
    agendaSegmentId: string,
  ): Promise<StoredBinding | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<BindingRowShape>(
        `${SELECT_BINDING}
          WHERE org_id = $1 AND artifact_id = $2 AND project_id = $3 AND agenda_segment_id = $4`,
        [orgId, artifactId, projectId, agendaSegmentId],
      );
      return r.rows[0] ? toStored(r.rows[0]) : null;
    });
  }

  async raiseMode(
    orgId: OrgId,
    bindingId: string,
    mode: BindingModeName,
    pinnedVersionId: string | null,
  ): Promise<void> {
    await this.db.withTenant(orgId, (s) =>
      // Only `mode` and `pinned_version_id` are in the SET list. The identity columns are
      // not settable from here at all, which is a second lock on top of 0008's trigger --
      // the trigger stops a hand-written UPDATE, this stops a future edit to this method.
      s.query(
        `UPDATE artifact_bindings SET mode = $3, pinned_version_id = $4
          WHERE org_id = $1 AND id = $2`,
        [orgId, bindingId, mode, pinnedVersionId],
      ),
    );
  }

  async findVersionIdByNumber(orgId: OrgId, artifactId: string, n: number): Promise<string | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{ id: string }>(
        `SELECT id FROM artifact_versions
          WHERE org_id = $1 AND artifact_id = $2 AND version_number = $3`,
        [orgId, artifactId, n],
      );
      return r.rows[0]?.id ?? null;
    });
  }

  async findAnchorsForArtifact(
    orgId: OrgId,
    artifactId: string,
  ): Promise<readonly CitationAnchor[]> {
    return this.db.withTenant(orgId, async (s) => {
      // No `WHERE mode = 'pinned'`: the citation rule is a predicate over the whole set
      // (`judgeCitation`), and it is kept there so it is asserted directly rather than
      // through a query.
      //
      // ⚠ MEASURED, not assumed: adding `AND mode = 'pinned'` here changes NO test outcome
      // (all 29 stay green), because `judgeCitation` still compares the version id. So this
      // is a testability preference, not a correctness one, and saying otherwise would be
      // the over-claim this project keeps catching. What IS load-bearing is returning the
      // rows at all -- emptying this list turns ten assertions red.
      const r = await s.query<{ mode: string; pinned_version_id: string | null }>(
        `SELECT mode, pinned_version_id FROM artifact_bindings
          WHERE org_id = $1 AND artifact_id = $2`,
        [orgId, artifactId],
      );
      return r.rows.map((row) => ({
        mode: row.mode as BindingModeName,
        pinnedVersionId: row.pinned_version_id,
      }));
    });
  }

  async artifactExists(orgId: OrgId, artifactId: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{ id: string }>(
        `SELECT id FROM artifacts WHERE org_id = $1 AND id = $2`,
        [orgId, artifactId],
      );
      return r.rows.length > 0;
    });
  }

  /** F120 / I-P17 -- feeds `STEP_REJECTS_ARTIFACT_TYPE`. */
  async findArtifactSource(orgId: OrgId, artifactId: string): Promise<ArtifactSource | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{ source: string }>(
        `SELECT source FROM artifacts WHERE org_id = $1 AND id = $2`,
        [orgId, artifactId],
      );
      return (r.rows[0]?.source as ArtifactSource | undefined) ?? null;
    });
  }

  /**
   * F120 / I-P45 -- feeds `STEP_CLOSED` / `STEP_REJECTS_ARTIFACT_TYPE`.
   *
   * `project_id = workshop_id` in the WHERE, not a join through a translation table: the
   * F116 supertype model (0018) makes the two the same value domain, which is the same fact
   * F118's composite foreign key on `artifact_bindings` relies on. Null when `agendaSegmentId`
   * names no segment in THIS project -- including a segment that exists but belongs to a
   * different workshop, which must be indistinguishable from "no such segment" here for the
   * same cross-workshop-leak reason `binding-segment-fk-no-orphan.test.ts` tests at the FK
   * level.
   */
  async findSegmentGate(
    orgId: OrgId,
    projectId: string,
    agendaSegmentId: string,
  ): Promise<StepGateSegment | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{ state: string; accepted_sources: string[] }>(
        `SELECT state, accepted_sources FROM agenda_segments
          WHERE org_id = $1 AND workshop_id = $2 AND id = $3`,
        [orgId, projectId, agendaSegmentId],
      );
      const row = r.rows[0];
      if (!row) return null;
      return {
        state: row.state as AgendaSegmentState,
        acceptedSources: row.accepted_sources as ArtifactSource[],
      };
    });
  }

  /**
   * E5's reference sites. `mode = 'pinned'` is in the WHERE and not left to the caller: a
   * live binding does not cite this version, it resolves to the head, and annotating it
   * would mark a citation that never rested on the withdrawn bytes.
   *
   * Ordered by id so `annotatedReferences` is stable -- an unordered list is one a caller
   * cannot compare, and comparing it is exactly what a withdrawal review does.
   */
  async listPinnedBindingsForVersion(
    orgId: OrgId,
    versionId: string,
  ): Promise<readonly ReferenceSite[]> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{
        id: string;
        project_id: string;
        agenda_segment_id: string;
        created_by: string;
      }>(
        `SELECT id, project_id, agenda_segment_id, created_by
           FROM artifact_bindings
          WHERE org_id = $1 AND pinned_version_id = $2 AND mode = 'pinned'
          ORDER BY id`,
        [orgId, versionId],
      );
      return r.rows.map((row) => ({
        bindingId: row.id,
        projectId: row.project_id,
        agendaSegmentId: row.agenda_segment_id,
        createdBy: row.created_by,
      }));
    });
  }

  async pinProjectDelivery(input: Parameters<DeliveryPinWriter["pinProjectDelivery"]>[0]) {
    return this.db.withTenant(input.orgId, async session => {
      // Serialize replacements, including the first pin when no slot row exists yet.
      const project = await session.query(
        `SELECT p.id FROM general_projects g JOIN projects p ON p.id = g.id AND p.org_id = g.org_id
          WHERE g.id = $1 AND g.org_id = $2 AND p.status <> 'archived' FOR UPDATE OF g`,
        [input.projectId, input.orgId],
      );
      if (!project.rows.length) return "missing" as const;
      const source = await session.query(
        `SELECT v.id FROM artifact_versions v JOIN artifacts a ON a.id = v.artifact_id AND a.org_id = v.org_id
          WHERE v.org_id = $1 AND v.id = $2 AND a.id = $3 AND a.project_id = $4`,
        [input.orgId, input.versionId, input.artifactId, input.projectId],
      );
      if (!source.rows.length) return "missing" as const;
      const active = (await session.query<{ id: string; artifact_version_id: string }>(
        `SELECT id, artifact_version_id FROM project_delivery_pins
          WHERE org_id = $1 AND project_id = $2 AND delivery_code = $3 AND superseded_at IS NULL`,
        [input.orgId, input.projectId, input.deliveryCode],
      )).rows[0];
      if (active?.artifact_version_id === input.versionId) return { bindingId: active.id };
      if ((active?.id ?? null) !== input.expectedBindingId) return "changed" as const;
      if (active) await session.query(
        `UPDATE project_delivery_pins SET superseded_at = now() WHERE org_id = $1 AND id = $2`,
        [input.orgId, active.id],
      );
      await session.query(
        `INSERT INTO project_delivery_pins (id, org_id, project_id, delivery_code, artifact_version_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [input.id, input.orgId, input.projectId, input.deliveryCode, input.versionId, input.actorId],
      );
      return { bindingId: input.id };
    });
  }

  async listForProject(
    orgId: OrgId,
    projectId: string,
    agendaSegmentId?: string,
  ): Promise<readonly Guarded<BackflowRow>[]> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{
        id: string;
        artifact_id: string;
        delivery_code: string | null;
        title: string;
        mode: string;
        pinned_version_id: string | null;
        created_by: string;
        version_number: number | null;
        pinned_by: string | null;
        pinned_at: Date | null;
      }>(
        // ONE query, one LATERAL per row. The alternative -- list the bindings, then fetch a
        // version for each -- makes the number of round trips proportional to the project's
        // history, and R9 requires this list to page.
        //
        // The LATERAL is the whole mode difference, written once:
        //   pinned  join the named version. Fixed. The source moving cannot reach it (I-8).
        //   live    take the artifact's highest version AT READ TIME. It moves, on purpose.
        //   draft   also resolved -- and then dropped by the use case, not by this WHERE
        //           clause, so "no drafts" stays distinguishable from "no rows".
        `SELECT b.id, b.artifact_id, NULL::text AS delivery_code, a.title, b.mode, b.pinned_version_id, b.created_by,
                v.version_number, v.pinned_by, v.pinned_at, b.created_at
           FROM artifact_bindings b
           JOIN artifacts a ON a.id = b.artifact_id AND a.org_id = b.org_id
           LEFT JOIN LATERAL (
             SELECT av.version_number, av.pinned_by, av.pinned_at
               FROM artifact_versions av
              WHERE av.org_id = b.org_id
                AND av.artifact_id = b.artifact_id
                AND (b.pinned_version_id IS NULL OR av.id = b.pinned_version_id)
              ORDER BY av.version_number DESC
              LIMIT 1
           ) v ON true
          WHERE b.org_id = $1 AND b.project_id = $2 AND ($3::text IS NULL OR b.agenda_segment_id = $3)
          UNION ALL
         SELECT p.id, a.id, p.delivery_code, a.title, 'pinned', v.id, p.created_by,
                v.version_number, v.pinned_by, v.pinned_at, p.created_at
           FROM project_delivery_pins p
           JOIN artifact_versions v ON v.id = p.artifact_version_id AND v.org_id = p.org_id
           JOIN artifacts a ON a.id = v.artifact_id AND a.org_id = p.org_id AND a.project_id = p.project_id
          WHERE p.org_id = $1 AND p.project_id = $2 AND p.superseded_at IS NULL AND $3::text IS NULL
          ORDER BY created_at, id`,
        [orgId, projectId, agendaSegmentId ?? null],
      );

      return r.rows.map((row) => {
        const payload: BackflowRow = {
          bindingId: row.id,
          ...(row.delivery_code ? { deliveryCode: row.delivery_code } : {}),
          artifactId: row.artifact_id,
          title: row.title,
          mode: row.mode as BindingModeName,
          pinnedVersionId: row.pinned_version_id,
          createdBy: row.created_by,
          resolved:
            row.version_number === null || row.pinned_by === null || row.pinned_at === null
              ? null
              : {
                  versionNumber: row.version_number,
                  pinnedBy: row.pinned_by,
                  // ISO, once, here. A `Date` crossing into a response body serialises
                  // differently depending on who does it, and `pinnedAt` is a contract string.
                  pinnedAt: row.pinned_at.toISOString(),
                },
        };
        // ⚠ `ref` and `sources` are the SAME object here, and that is a gap, not a choice.
        //
        // A backflow row is derived: it exists because a binding points at an artifact, and
        // I-13 says its effective visibility is the ORIGINAL's, only ever narrower. Saying so
        // properly means `ref` = the binding and `sources` = [the artifact]. But `ObjectRef`
        // is a closed three-member enum -- `project | artifact | segment` -- with no member
        // for a binding, in the contract AND in `acl_bindings.object_kind`. There is no way
        // to name this row as itself.
        //
        // So it is named as its artifact, which yields the RIGHT verdict (one source, so the
        // strictest scope is that source's) by collapsing the derivation rather than
        // traversing it. The consequence is measured, not assumed: emptying `sources` here
        // changes no test outcome, because `ref` is judged directly and gives the same
        // answer. That is recorded in `backflow-list-fields.test.ts` as a gap assertion
        // instead of being presented as I-13 coverage.
        return guard<BackflowRow>({ kind: "artifact", id: row.artifact_id }, payload, [
          { kind: "artifact", id: row.artifact_id },
        ]);
      });
    });
  }
}

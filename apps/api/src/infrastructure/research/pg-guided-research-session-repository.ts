import { research } from "@repo/contracts";
import type { DatabasePort } from "../../application/ports/database.port";
import {
  InvalidGuidedResearchCollaboratorError,
  GuidedResearchCreateReplayMismatchError,
  type GuidedResearchBrief,
  GuidedResearchCheckpointConflictError,
  GuidedResearchDirectionsNotConfirmedError,
  GuidedResearchStageConflictError,
  type GuidedResearchDirection,
  type GuidedResearchOutlineSection,
  type GuidedResearchSession,
  type GuidedResearchSessionRepository,
  type GuardedGuidedResearchSession,
} from "../../application/research/guided-session-ports";
import type { OrgId } from "../../domain/org-id";
import { guard } from "../../application/security/permission-filter";

interface Row {
  id: string;
  title: string;
  runtime_topic?: string | null;
  runtime_brief_generated?: boolean;
  runtime_error?: string | null;
  runtime_lease_until?: string | null;
  tags: string[];
  brief: GuidedResearchBrief;
  brief_version: number;
  brief_confirmed_at: Date | string | null;
  directions: GuidedResearchSession["directions"];
  outline: GuidedResearchSession["outline"];
  stage: GuidedResearchSession["stage"];
  resume_stage: GuidedResearchSession["resumeStage"];
  status: GuidedResearchSession["status"];
  progress: number;
  source_count: number;
  report_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  owner_user_id: string;
  is_collaborator: boolean;
}

const COLUMNS = "g.id, g.title, g.tags, g.brief, g.brief_version, g.brief_confirmed_at, g.directions, g.outline, g.stage, g.resume_stage, g.status, g.progress, g.source_count, g.report_id, g.created_at, g.updated_at, g.owner_user_id";
const COLLABORATOR_PROJECTION = `EXISTS (
  SELECT 1 FROM guided_research_session_collaborators c
   WHERE c.org_id = g.org_id AND c.session_id = g.id AND c.user_id = $2
) AS is_collaborator`;

function project(row: Row): GuidedResearchSession {
  // The runtime can stop after its last checkpoint, leaving the session active indefinitely.
  // Mirror the detail page's error/lease checks without loading sources or altering the retry stage.
  const interrupted = row.status === "active" && (row.runtime_error ||
    (row.runtime_lease_until && Date.parse(row.runtime_lease_until) <= Date.now()));
  return {
    sessionId: row.id,
    title: row.runtime_brief_generated === undefined ? row.title : research.guidedResearchHeading({
      brief: { topic: row.runtime_topic ?? "" }, generatedNodes: row.runtime_brief_generated ? ["brief"] : [],
    }, row.title),
    tags: row.tags,
    brief: row.brief,
    briefVersion: row.brief_version,
    briefConfirmedAt: row.brief_confirmed_at === null ? null : new Date(row.brief_confirmed_at).toISOString(),
    directions: row.directions,
    outline: row.outline,
    stage: row.stage,
    resumeStage: row.resume_stage,
    status: interrupted ? "failed" : row.status,
    progress: row.progress,
    sourceCount: row.source_count,
    reportId: row.report_id,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function guarded(row: Row): GuardedGuidedResearchSession {
  return {
    item: guard({ kind: "research", id: row.id }, project(row)),
    ownerUserId: row.owner_user_id,
    isExplicitCollaborator: row.is_collaborator,
  };
}

function sameBrief(left: GuidedResearchBrief, right: GuidedResearchBrief): boolean {
  return left.topic === right.topic
    && left.goal === right.goal
    && left.timeRange === right.timeRange
    && left.region === right.region
    && left.focus === right.focus;
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return JSON.stringify([...left]) === JSON.stringify([...right]);
}

export class PgGuidedResearchSessionRepository implements GuidedResearchSessionRepository {
  constructor(private readonly db: DatabasePort) {}

  async create(input: {
    orgId: OrgId; ownerUserId: string; idempotencyKey: string;
    title: string; tags: readonly string[];
    collaboratorUserIds: readonly string[]; brief: GuidedResearchBrief;
  }): Promise<GuardedGuidedResearchSession> {
    return this.db.withTenant(input.orgId, async (session) => {
      if (input.collaboratorUserIds.length > 0) {
        const members = await session.query<{ user_id: string }>(
          `SELECT user_id FROM org_memberships WHERE org_id = $1 AND user_id = ANY($2::text[])`,
          [input.orgId, input.collaboratorUserIds],
        );
        if (members.rows.length !== input.collaboratorUserIds.length) {
          throw new InvalidGuidedResearchCollaboratorError();
        }
      }
      const inserted = await session.query<Row>(
        `INSERT INTO guided_research_sessions
           (id, org_id, owner_user_id, idempotency_key, title, tags, brief, brief_confirmed_at, stage, resume_stage, progress)
         VALUES ('grs_' || replace(gen_random_uuid()::text, '-', ''), $1, $2, $3, $4, $5::text[], $6::jsonb, now(), 'directions', 'directions', 20)
         ON CONFLICT (org_id, owner_user_id, idempotency_key) DO NOTHING
         RETURNING id, title, tags, brief, brief_version, brief_confirmed_at, directions, outline, stage, resume_stage, status, progress, source_count, report_id, created_at, updated_at, owner_user_id, false AS is_collaborator`,
        [input.orgId, input.ownerUserId, input.idempotencyKey, input.title, input.tags, JSON.stringify(input.brief)],
      );
      const row = inserted.rows[0] ?? (await session.query<Row>(
        `SELECT ${COLUMNS}, false AS is_collaborator FROM guided_research_sessions g
          WHERE g.org_id = $1 AND g.owner_user_id = $2 AND g.idempotency_key = $3`,
        [input.orgId, input.ownerUserId, input.idempotencyKey],
      )).rows[0];
      if (!row) throw new Error("guided research session idempotency replay disappeared");
      if (inserted.rows.length === 0) {
        const existingCollaborators = await session.query<{ user_id: string }>(
          `SELECT user_id FROM guided_research_session_collaborators
            WHERE org_id = $1 AND session_id = $2 ORDER BY user_id`,
          [input.orgId, row.id],
        );
        const requested = [...input.collaboratorUserIds].sort();
        const existing = existingCollaborators.rows.map((item) => item.user_id);
        if (row.title !== input.title || !sameStrings(row.tags, input.tags)
          || !sameBrief(row.brief, input.brief) || JSON.stringify(existing) !== JSON.stringify(requested)) {
          throw new GuidedResearchCreateReplayMismatchError();
        }
      }
      if (input.collaboratorUserIds.length > 0) {
        await session.query(
          `INSERT INTO guided_research_session_collaborators (session_id, org_id, user_id, added_by)
           SELECT $1, $2, unnest($3::text[]), $4
           ON CONFLICT (session_id, user_id) DO NOTHING`,
          [row.id, input.orgId, input.collaboratorUserIds, input.ownerUserId],
        );
      }
      return guarded(row);
    });
  }

  async updateMetadata(input: {
    orgId: OrgId; viewerUserId: string; sessionId: string; title: string; tags: readonly string[];
  }): Promise<GuardedGuidedResearchSession | null> {
    return this.db.withTenant(input.orgId, async (session) => {
      const result = await session.query<Row>(
        `UPDATE guided_research_sessions g SET title = $4, tags = $5::text[], updated_at = now()
          WHERE g.org_id = $1 AND g.id = $3 AND g.archived_at IS NULL
            AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})
          RETURNING ${COLUMNS}, ${COLLABORATOR_PROJECTION}`,
        [input.orgId, input.viewerUserId, input.sessionId, input.title, input.tags],
      );
      return result.rows[0] ? guarded(result.rows[0]) : null;
    });
  }

  async archiveVisible(orgId: OrgId, viewerUserId: string, sessionId: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (session) => {
      // Keep source/report foreign keys and in-flight runtime writes intact. Runtime
      // updates never touch archived_at, so completion cannot restore a removed card.
      const result = await session.query<{ id: string }>(
        `UPDATE guided_research_sessions g SET archived_at = COALESCE(g.archived_at, now())
          WHERE g.org_id = $1 AND g.id = $3
            AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})
          RETURNING g.id`,
        [orgId, viewerUserId, sessionId],
      );
      return result.rows.length > 0;
    });
  }

  async listVisible(orgId: OrgId, viewerUserId: string): Promise<readonly GuardedGuidedResearchSession[]> {
    return this.db.withTenant(orgId, async (session) => {
      const result = await session.query<Row>(
        `SELECT ${COLUMNS}, ${COLLABORATOR_PROJECTION},
            r.state->'brief'->>'topic' AS runtime_topic,
            r.state->>'errorCode' AS runtime_error,
            r.state->>'leaseUntil' AS runtime_lease_until,
            COALESCE(r.state->'generatedNodes' ? 'brief', false) AS runtime_brief_generated
          FROM guided_research_sessions g
          LEFT JOIN guided_research_runtime r ON r.org_id = g.org_id AND r.session_id = g.id
          WHERE g.org_id = $1 AND g.archived_at IS NULL
            AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})
          ORDER BY g.updated_at DESC, g.id DESC`,
        [orgId, viewerUserId],
      );
      return result.rows.map(guarded);
    });
  }

  async findVisible(orgId: OrgId, viewerUserId: string, sessionId: string): Promise<GuardedGuidedResearchSession | null> {
    return this.db.withTenant(orgId, async (session) => {
      const result = await session.query<Row>(
        `SELECT ${COLUMNS}, ${COLLABORATOR_PROJECTION} FROM guided_research_sessions g
          WHERE g.org_id = $1 AND g.id = $3
            AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})`,
        [orgId, viewerUserId, sessionId],
      );
      return result.rows[0] ? guarded(result.rows[0]) : null;
    });
  }

  async confirmBrief(input: {
    orgId: OrgId; viewerUserId: string; sessionId: string; briefVersion: number; brief: GuidedResearchBrief;
  }): Promise<GuardedGuidedResearchSession | null> {
    return this.db.withTenant(input.orgId, async (session) => {
      const currentResult = await session.query<Row>(
        `SELECT ${COLUMNS}, ${COLLABORATOR_PROJECTION} FROM guided_research_sessions g
          WHERE g.org_id = $1 AND g.id = $3
            AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})
          FOR UPDATE`,
        [input.orgId, input.viewerUserId, input.sessionId],
      );
      const current = currentResult.rows[0];
      if (!current) return null;
      if (current.brief_version !== input.briefVersion) throw new GuidedResearchCheckpointConflictError();

      const updated = await session.query<Row>(
        `UPDATE guided_research_sessions g
            SET brief = $4::jsonb, brief_version = brief_version + 1, brief_confirmed_at = now(),
                directions = '{"candidateVersion":null,"confirmedVersion":null,"versions":[]}'::jsonb,
                outline = '{"candidateVersion":null,"confirmedVersion":null,"versions":[]}'::jsonb,
                stage = 'directions', resume_stage = 'directions', status = 'active', progress = 20,
                source_count = 0, report_id = NULL, updated_at = now()
          WHERE g.org_id = $1 AND g.id = $3
            AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})
          RETURNING ${COLUMNS}, ${COLLABORATOR_PROJECTION}`,
        [input.orgId, input.viewerUserId, input.sessionId, JSON.stringify(input.brief)],
      );
      return updated.rows[0] ? guarded(updated.rows[0]) : null;
    });
  }

  private async mutateCheckpoint(input: {
    orgId: OrgId; viewerUserId: string; sessionId: string;
    mutation: "generate-directions" | "confirm-directions" | "generate-outline" | "confirm-outline";
    candidateVersion?: number; items: readonly GuidedResearchDirection[] | readonly GuidedResearchOutlineSection[];
  }): Promise<GuardedGuidedResearchSession | null> {
    return this.db.withTenant(input.orgId, async (session) => {
      const currentResult = await session.query<Row>(
        `SELECT ${COLUMNS}, ${COLLABORATOR_PROJECTION} FROM guided_research_sessions g
          WHERE g.org_id = $1 AND g.id = $3
            AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})
          FOR UPDATE`,
        [input.orgId, input.viewerUserId, input.sessionId],
      );
      const current = currentResult.rows[0];
      if (!current) return null;
      const now = new Date().toISOString();
      let directions = current.directions;
      let outline = current.outline;
      let stage = current.stage;
      let resumeStage = current.resume_stage;
      let status = current.status;
      let progress = current.progress;
      let sourceCount = current.source_count;
      let reportId = current.report_id;
      const isAtStage = (...allowed: GuidedResearchSession["stage"][]) =>
        current.stage === current.resume_stage && allowed.includes(current.stage);

      if (input.mutation === "generate-directions") {
        if (!isAtStage("directions", "outline", "researching", "report")) throw new GuidedResearchStageConflictError();
        const version = Math.max(0, ...directions.versions.map((item) => item.version)) + 1;
        directions = { ...directions, candidateVersion: version, versions: [...directions.versions, { version, items: input.items as GuidedResearchDirection[], createdAt: now, confirmedAt: null }] };
      } else if (input.mutation === "confirm-directions") {
        if (!isAtStage("directions", "outline", "researching", "report")) throw new GuidedResearchStageConflictError();
        if (directions.candidateVersion !== input.candidateVersion) throw new GuidedResearchCheckpointConflictError();
        const version = Math.max(0, ...directions.versions.map((item) => item.version)) + 1;
        directions = { candidateVersion: version, confirmedVersion: version, versions: [...directions.versions, { version, items: input.items as GuidedResearchDirection[], createdAt: now, confirmedAt: now }] };
        outline = { candidateVersion: null, confirmedVersion: null, versions: [] };
        stage = "outline"; resumeStage = "outline";
        status = "active"; progress = 40; sourceCount = 0; reportId = null;
      } else if (input.mutation === "generate-outline") {
        if (directions.confirmedVersion === null) throw new GuidedResearchDirectionsNotConfirmedError();
        if (!isAtStage("outline", "researching", "report")) throw new GuidedResearchStageConflictError();
        const version = Math.max(0, ...outline.versions.map((item) => item.version)) + 1;
        outline = { ...outline, candidateVersion: version, versions: [...outline.versions, { version, items: input.items as GuidedResearchOutlineSection[], createdAt: now, confirmedAt: null }] };
      } else {
        if (!isAtStage("outline", "researching", "report")) throw new GuidedResearchStageConflictError();
        if (outline.candidateVersion !== input.candidateVersion) throw new GuidedResearchCheckpointConflictError();
        const version = Math.max(0, ...outline.versions.map((item) => item.version)) + 1;
        outline = { candidateVersion: version, confirmedVersion: version, versions: [...outline.versions, { version, items: input.items as GuidedResearchOutlineSection[], createdAt: now, confirmedAt: now }] };
        stage = "researching"; resumeStage = "researching";
        status = "active"; progress = 60; sourceCount = 0; reportId = null;
      }
      const updated = await session.query<Row>(
        `UPDATE guided_research_sessions g SET directions = $4::jsonb, outline = $5::jsonb,
           stage = $6, resume_stage = $7, status = $8, progress = $9, source_count = $10,
           report_id = $11, updated_at = now()
         WHERE g.org_id = $1 AND g.id = $3
           AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})
         RETURNING id, title, tags, brief, brief_version, brief_confirmed_at, directions, outline, stage, resume_stage, status,
           progress, source_count, report_id, created_at, updated_at, owner_user_id,
           ${COLLABORATOR_PROJECTION}`,
        [input.orgId, input.viewerUserId, input.sessionId, JSON.stringify(directions), JSON.stringify(outline), stage, resumeStage, status, progress, sourceCount, reportId],
      );
      return updated.rows[0] ? guarded(updated.rows[0]) : null;
    });
  }

  generateDirections(input: { orgId: OrgId; viewerUserId: string; sessionId: string; items: readonly GuidedResearchDirection[] }) {
    return this.mutateCheckpoint({ ...input, mutation: "generate-directions" });
  }
  confirmDirections(input: { orgId: OrgId; viewerUserId: string; sessionId: string; candidateVersion: number; items: readonly GuidedResearchDirection[] }) {
    return this.mutateCheckpoint({ ...input, mutation: "confirm-directions" });
  }
  generateOutline(input: { orgId: OrgId; viewerUserId: string; sessionId: string; items: readonly GuidedResearchOutlineSection[] }) {
    return this.mutateCheckpoint({ ...input, mutation: "generate-outline" });
  }
  confirmOutline(input: { orgId: OrgId; viewerUserId: string; sessionId: string; candidateVersion: number; items: readonly GuidedResearchOutlineSection[] }) {
    return this.mutateCheckpoint({ ...input, mutation: "confirm-outline" });
  }

  private async transition(input: {
    orgId: OrgId; viewerUserId: string; sessionId: string;
    mutation: "finish-collection" | "complete"; sourceCount?: number;
  }): Promise<GuardedGuidedResearchSession | null> {
    return this.db.withTenant(input.orgId, async (session) => {
      const currentResult = await session.query<Row>(
        `SELECT ${COLUMNS}, ${COLLABORATOR_PROJECTION} FROM guided_research_sessions g
          WHERE g.org_id = $1 AND g.id = $3
            AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})
          FOR UPDATE`,
        [input.orgId, input.viewerUserId, input.sessionId],
      );
      const current = currentResult.rows[0];
      if (!current) return null;

      if (input.mutation === "finish-collection") {
        if ((current.stage !== "researching" && current.stage !== "report") || current.outline.confirmedVersion === null) {
          throw new GuidedResearchStageConflictError();
        }
        const updated = await session.query<Row>(
          `UPDATE guided_research_sessions g
             SET stage = 'report', resume_stage = 'report', status = 'active', progress = 90, source_count = $4,
                 report_id = COALESCE(g.report_id, $5), updated_at = now()
           WHERE g.org_id = $1 AND g.id = $3
             AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})
           RETURNING ${COLUMNS}, ${COLLABORATOR_PROJECTION}`,
          [input.orgId, input.viewerUserId, input.sessionId, input.sourceCount, `guided-report-${input.sessionId}`],
        );
        return updated.rows[0] ? guarded(updated.rows[0]) : null;
      }

      if (current.stage !== "report") throw new GuidedResearchStageConflictError();
      const updated = await session.query<Row>(
        `UPDATE guided_research_sessions g SET status = 'completed', progress = 100, updated_at = now()
         WHERE g.org_id = $1 AND g.id = $3
           AND (g.owner_user_id = $2 OR ${COLLABORATOR_PROJECTION.replace(" AS is_collaborator", "")})
         RETURNING ${COLUMNS}, ${COLLABORATOR_PROJECTION}`,
        [input.orgId, input.viewerUserId, input.sessionId],
      );
      return updated.rows[0] ? guarded(updated.rows[0]) : null;
    });
  }

  finishCollection(input: { orgId: OrgId; viewerUserId: string; sessionId: string; sourceCount: number }) {
    return this.transition({ ...input, mutation: "finish-collection" });
  }

  complete(input: { orgId: OrgId; viewerUserId: string; sessionId: string }) {
    return this.transition({ ...input, mutation: "complete" });
  }
}

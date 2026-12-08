import { randomUUID } from "node:crypto";
import { PilotEvidence, type PilotAssessment, type PilotCommand, type PilotDecision, type PilotDecisionInput, type PilotEvent, type PilotLedger } from "@repo/contracts/consulting-pilot";
import { authorize, type AuthorizeDeps } from "../../application/identity/authorize";
import { discloseDecided, guard, isDisclosed } from "../../application/security/permission-filter";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import {
  buildPilotEvidence, releaseReviewGaps, resolvePilotSample, routePilotSample, type ConsultingPilotEvents, type PilotEventScope,
} from "../../application/workflow/consulting-pilot-events";

type Scope = Parameters<ConsultingPilotEvents["read"]>[0];
export type PilotBatchRow = {
  id: string;
  origin_run_id: string;
  pin_id: string;
  artifact_version_id: string;
  queue: string;
  sample_limit: number;
  opened_at: Date;
  approved_by: string;
  active: boolean;
  stopped: boolean;
};
type EventRow = {
  id: string;
  sample_id: string;
  event_slot: number;
  kind: PilotEvent["kind"];
  reason: PilotEvent["reason"];
  risk: "routine" | "high" | null;
  policy_ref: string | null;
  resolution_ref: string | null;
  actor_id: string;
  recorded_at: Date;
};

function eventView(row: EventRow): PilotEvent {
  return {
    id: row.id, sampleId: row.sample_id, kind: row.kind, reason: row.reason,
    policyRef: row.policy_ref, resolutionRef: row.resolution_ref, actorId: row.actor_id, recordedAt: row.recorded_at.toISOString(),
  };
}
const eventFields = "id, sample_id, event_slot, kind, reason, risk, policy_ref, resolution_ref, actor_id, recorded_at";

export async function findBatch(session: TenantSession, scope: Scope) {
  const [row] = (await session.query<PilotBatchRow>(`
    SELECT b.id, b.origin_run_id, b.pin_id, b.artifact_version_id, b.queue, b.sample_limit, b.opened_at,
           b.approved_by, (pin.superseded_at IS NULL AND p.status <> 'archived') AS active,
           EXISTS (SELECT 1 FROM consulting_pilot_decisions pd WHERE pd.org_id = b.org_id AND pd.batch_id = b.id AND pd.choice = 'stop') AS stopped
      FROM consulting_pilot_batches b
      JOIN project_delivery_pins pin ON pin.org_id = b.org_id AND pin.project_id = b.project_id AND pin.id = b.pin_id
      JOIN projects p ON p.org_id = b.org_id AND p.id = b.project_id
      JOIN general_project_members m ON m.org_id = b.org_id AND m.project_id = b.project_id AND m.user_id = $3
      JOIN org_memberships om ON om.org_id = m.org_id AND om.user_id = m.user_id
     WHERE b.org_id = $1 AND b.project_id = $2 AND ($4::text IS NULL OR b.id = $4)
     ORDER BY active DESC, b.opened_at DESC, b.id DESC LIMIT 1`,
  [scope.orgId, scope.projectId, scope.userId, scope.batchId ?? null])).rows;
  return row ?? null;
}

async function readEvents(session: TenantSession, scope: Scope, batchId: string) {
  const { rows } = await session.query<EventRow>(`
    SELECT ${eventFields} FROM consulting_pilot_events
     WHERE org_id = $1 AND batch_id = $2 ORDER BY recorded_at, event_slot, id`, [scope.orgId, batchId]);
  return rows.map(eventView);
}

export async function checkRoster(session: TenantSession, scope: Scope) {
  const membership = await session.query(`
    SELECT 1 FROM general_project_members m
    JOIN org_memberships om ON om.org_id = m.org_id AND om.user_id = m.user_id
    WHERE m.org_id = $1 AND m.project_id = $2 AND m.user_id = $3`,
  [scope.orgId, scope.projectId, scope.userId]);
  return membership.rows.length > 0;
}

export async function lockProject(session: TenantSession, scope: Scope) {
  const lock = await session.query(`
    SELECT g.id FROM general_projects g JOIN projects p ON p.id = g.id AND p.org_id = g.org_id
     WHERE g.id = $1 AND g.org_id = $2 FOR UPDATE OF g, p`, [scope.projectId, scope.orgId]);
  return lock.rows.length > 0;
}

type DecisionRow = {
  id: string; batch_id: string; choice: PilotDecision["choice"]; reason: string;
  evidence: unknown; decided_by: string; decided_at: Date;
};
const decisionFields = "id, batch_id, choice, reason, evidence, decided_by, decided_at";
function decisionView(row: DecisionRow): PilotDecision {
  return {
    id: row.id, batchId: row.batch_id, choice: row.choice, reason: row.reason, evidence: PilotEvidence.parse(row.evidence),
    decidedBy: row.decided_by, decidedAt: row.decided_at.toISOString(),
  };
}

export async function latestPilotDecision(session: TenantSession, scope: Scope, batchId: string) {
  const [row] = (await session.query<DecisionRow>(`
    SELECT ${decisionFields} FROM consulting_pilot_decisions
     WHERE org_id = $1 AND batch_id = $2 ORDER BY decided_at DESC, id DESC LIMIT 1`,
  [scope.orgId, batchId])).rows;
  return row ? decisionView(row) : null;
}

export async function evidenceFor(session: TenantSession, scope: Scope, batch: PilotBatchRow) {
  // Only approved project report metadata travels with the batch. Content stays in the file-access path.
  const [report] = (await session.query<NonNullable<PilotEvidence["report"]>>(`
    SELECT pin.id AS "bindingId", v.id AS "artifactVersionId", v.version_number AS "version"
      FROM project_delivery_pins pin
      JOIN project_delivery_reviews r ON r.org_id = pin.org_id AND r.pin_id = pin.id
      JOIN artifact_versions v ON v.org_id = pin.org_id AND v.id = pin.artifact_version_id
      JOIN artifacts a ON a.org_id = v.org_id AND a.id = v.artifact_id AND a.project_id = pin.project_id
     WHERE pin.org_id = $1 AND pin.project_id = $2 AND pin.delivery_code = 'A18-T18'
       AND pin.superseded_at IS NULL AND r.decision = 'accepted' AND a.deleted_at IS NULL AND NOT a.confidential
       AND r.decided_at >= $3 AND NOT EXISTS (
         SELECT 1 FROM consulting_pilot_events e WHERE e.org_id = pin.org_id AND e.batch_id = $4 AND e.recorded_at > r.decided_at
       )`,
   [scope.orgId, scope.projectId, batch.opened_at, batch.id])).rows;
  return buildPilotEvidence(batch.id, batch.pin_id, await readEvents(session, scope, batch.id), report ?? null);
}

export class PgConsultingPilotEvents implements ConsultingPilotEvents {
  constructor(private readonly db: DatabasePort, private readonly auth: AuthorizeDeps) {}

  private decision(input: Scope) {
    return authorize(this.auth, {
      orgId: input.orgId, userId: input.userId, projectId: input.projectId,
      object: { kind: "project", id: input.projectId }, action: "read.published",
    });
  }

  async read(input: Scope): Promise<PilotLedger | null> {
    const decision = await this.decision(input);
    if (!decision.allowed) return null;
    const result = await this.db.withTenant(input.orgId, async session => {
      const batch = await findBatch(session, input);
      if (!batch && (input.batchId || !await checkRoster(session, input))) return null;
      const events = batch ? await readEvents(session, input, batch.id) : [];
      return guard({ kind: "project", id: input.projectId }, {
        batch: batch && {
          id: batch.id, bindingId: batch.pin_id, artifactVersionId: batch.artifact_version_id, originRunId: batch.origin_run_id,
          queue: batch.queue, sampleLimit: batch.sample_limit, openedAt: batch.opened_at.toISOString(),
          active: batch.active, stopped: batch.stopped,
          canRegister: batch.active && !batch.stopped, canReview: batch.active && !batch.stopped && batch.approved_by === input.userId,
        },
        events,
      });
    });
    if (!result) return null;
    const view = discloseDecided(result, decision);
    return isDisclosed(view) ? view.payload : null;
  }

  async record(input: PilotEventScope, command: PilotCommand): ReturnType<ConsultingPilotEvents["record"]> {
    const decision = await this.decision(input);
    if (!decision.allowed) return "not_found";
    const result = await this.db.withTenant(input.orgId, async session => {
      // Serialize intake, dispositions, version changes and archival for this project.
      if (!await lockProject(session, input)) return "not_found" as const;
      const batch = await findBatch(session, input);
      if (!batch) return "not_found" as const;
      if (!batch.active) return "batch_changed" as const;
      if (batch.stopped) return "batch_stopped" as const;
      if (command.action !== "register" && batch.approved_by !== input.userId) return "not_reviewer" as const;

      const [intake, resolved] = (await session.query<EventRow>(`
        SELECT ${eventFields} FROM consulting_pilot_events
         WHERE org_id = $1 AND batch_id = $2 AND sample_id = $3 ORDER BY event_slot`,
      [input.orgId, input.batchId, command.sampleId])).rows;

      const protect = (row: EventRow) => guard({ kind: "project", id: input.projectId }, eventView(row));
      if (command.action === "register") {
        if (intake) {
          return intake.risk === command.risk && intake.policy_ref === command.policyRef ? protect(intake) : "sample_conflict" as const;
        }
        const { rows } = await session.query<{ used: number }>(`
          SELECT count(*)::integer AS used FROM consulting_pilot_events
           WHERE org_id = $1 AND batch_id = $2 AND event_slot = 1`, [input.orgId, input.batchId]);
        if ((rows[0]?.used ?? 0) >= batch.sample_limit) return "sample_limit" as const;
        return protect(await this.append(session, input, command, routePilotSample(command)));
      }

      const disposition = intake && resolvePilotSample(intake.kind, command);
      if (!disposition) return "invalid_disposition" as const;
      if (resolved) {
        return resolved.resolution_ref === command.resolutionRef && resolved.kind === disposition.kind
          ? protect(resolved) : "sample_conflict" as const;
      }
      return protect(await this.append(session, input, command, disposition));
    });
    if (typeof result === "string") return result;
    const disclosed = discloseDecided(result, decision);
    return isDisclosed(disclosed) ? disclosed.payload : "not_found";
  }

  async assessment(input: Scope): Promise<PilotAssessment | null> {
    const decision = await this.decision(input);
    if (!decision.allowed) return null;
    const result = await this.db.withTenant(input.orgId, async session => {
      const batch = await findBatch(session, input);
      if (!batch && (input.batchId || !await checkRoster(session, input))) return null;
      const evidence = batch ? await evidenceFor(session, input, batch) : null;
      const rows = batch ? (await session.query<DecisionRow>(`
        SELECT ${decisionFields} FROM consulting_pilot_decisions
         WHERE org_id = $1 AND batch_id = $2 ORDER BY decided_at DESC, id DESC`,
      [input.orgId, batch.id])).rows : [];
      const view: PilotAssessment = {
        batch: batch && {
          id: batch.id, queue: batch.queue, active: batch.active, stopped: batch.stopped,
          canDecide: batch.active && !batch.stopped && batch.approved_by === input.userId,
        },
        evidence, decisions: rows.map(decisionView), releaseReviewGaps: evidence ? releaseReviewGaps(evidence) : [],
      };
      return guard({ kind: "project", id: input.projectId }, view);
    });
    if (!result) return null;
    const view = discloseDecided(result, decision);
    return isDisclosed(view) ? view.payload : null;
  }

  async decide(input: PilotEventScope, command: PilotDecisionInput): ReturnType<ConsultingPilotEvents["decide"]> {
    const access = await this.decision(input);
    if (!access.allowed) return "not_found";
    const result = await this.db.withTenant(input.orgId, async session => {
      if (!await lockProject(session, input)) return "not_found" as const;
      const batch = await findBatch(session, input);
      if (!batch) return "not_found" as const;
      if (batch.approved_by !== input.userId) return "not_reviewer" as const;
      const protect = (row: DecisionRow) => guard({ kind: "project", id: input.projectId }, decisionView(row));
      const [prior] = (await session.query<DecisionRow>(`
        SELECT ${decisionFields} FROM consulting_pilot_decisions
         WHERE org_id = $1 AND batch_id = $2 AND choice = $3 AND evidence_digest = $4`,
      [input.orgId, batch.id, command.choice, command.evidenceDigest])).rows;
      if (prior) return prior.reason === command.reason ? protect(prior) : "evidence_changed" as const;

      if (!batch.active) return "batch_changed" as const;
      if (batch.stopped) return "batch_stopped" as const;
      const evidence = await evidenceFor(session, input, batch);
      if (evidence.digest !== command.evidenceDigest) return "evidence_changed" as const;
      if (command.choice === "submit_release_review" && releaseReviewGaps(evidence).length) return "release_review_blocked" as const;
      const [row] = (await session.query<DecisionRow>(`
        INSERT INTO consulting_pilot_decisions (id, org_id, batch_id, choice, reason, evidence_digest, evidence, decided_by, decided_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,clock_timestamp()) RETURNING ${decisionFields}`,
      [randomUUID(), input.orgId, batch.id, command.choice, command.reason, evidence.digest, JSON.stringify(evidence), input.userId])).rows;
      if (!row) throw new Error("CONSULTING_PILOT_DECISION_NOT_RECORDED");
      return protect(row);
    });
    if (typeof result === "string") return result;
    const view = discloseDecided(result, access);
    return isDisclosed(view) ? view.payload : "not_found";
  }

  private async append(session: TenantSession, input: PilotEventScope, command: PilotCommand, outcome: Pick<PilotEvent, "kind" | "reason">) {
    const register = command.action === "register";
    const [row] = (await session.query<EventRow>(`
      INSERT INTO consulting_pilot_events (
        id, org_id, batch_id, sample_id, event_slot, kind, reason, risk, policy_ref, resolution_ref, actor_id, recorded_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,clock_timestamp()) RETURNING ${eventFields}`,
    [randomUUID(), input.orgId, input.batchId, command.sampleId, register ? 1 : 2, outcome.kind, outcome.reason,
     register ? command.risk : null, register ? command.policyRef : null, register ? null : command.resolutionRef, input.userId])).rows;
    if (!row) throw new Error("CONSULTING_PILOT_EVENT_NOT_RECORDED");
    return row;
  }
}

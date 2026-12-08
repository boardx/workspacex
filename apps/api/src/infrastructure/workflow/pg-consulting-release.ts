import { createHash, randomUUID } from "node:crypto";
import { FollowthroughEvent, followthroughDeliverables, type FollowthroughAction, type FollowthroughInput, type FollowthroughView, ReleaseEvidence, type ReleaseArtifact, type ReleaseOverview, type ReleasePacket, type ReleasePacketInput, type ReleaseSignoff, type ReleaseSignoffInput } from "@repo/contracts/consulting-release";
import { authorize, type AuthorizeDeps } from "../../application/identity/authorize";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import { discloseDecided, guard, isDisclosed } from "../../application/security/permission-filter";
import type { ConsultingRelease, ReleaseScope } from "../../application/workflow/consulting-release";
import { checkRoster, evidenceFor, findBatch, latestPilotDecision, lockProject, type PilotBatchRow } from "./pg-consulting-pilot-events";

type PacketRow = {
  id: string; batch_id: string; packet_digest: string; evidence: unknown;
  business_reviewer_id: string; it_reviewer_id: string; opened_by: string; recorded_at: Date;
  queue: string; first_wave_limit: number; opens_at: Date; closes_at: Date; rollback_ref: string;
};
type SignoffRow = {
  id: string; review_id: string; role: ReleaseSignoff["role"]; actor_id: string;
  decision: ReleaseSignoff["decision"]; reason: string | null; signed_at: Date;
};
type Member = { user_id: string; role: "owner" | "collaborator" };
type ReportRow = ReleaseArtifact & { code: string; acceptedAt: Date };
const packetFields = "id, batch_id, packet_digest, evidence, business_reviewer_id, it_reviewer_id, opened_by, recorded_at, queue, first_wave_limit, opens_at, closes_at, rollback_ref";
const signoffFields = "id, review_id, role, actor_id, decision, reason, signed_at";
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function packetView(row: PacketRow): ReleasePacket {
  return {
    id: row.id, batchId: row.batch_id, packetDigest: row.packet_digest, evidence: ReleaseEvidence.parse(row.evidence),
    businessReviewerId: row.business_reviewer_id, itReviewerId: row.it_reviewer_id,
    openedBy: row.opened_by, recordedAt: row.recorded_at.toISOString(), queue: row.queue,
    firstWaveLimit: row.first_wave_limit, opensAt: row.opens_at.toISOString(), closesAt: row.closes_at.toISOString(),
    rollbackRef: row.rollback_ref,
  };
}

function signoffView(row: SignoffRow): ReleaseSignoff {
  return {
    id: row.id, packetId: row.review_id, role: row.role, actorId: row.actor_id,
    decision: row.decision, reason: row.reason, signedAt: row.signed_at.toISOString(),
  };
}

async function roster(session: TenantSession, scope: ReleaseScope) {
  const { rows } = await session.query<Member>(`
    SELECT m.user_id, m.role FROM general_project_members m
    JOIN org_memberships org ON org.org_id = m.org_id AND org.user_id = m.user_id
    WHERE m.org_id = $1 AND m.project_id = $2 ORDER BY m.user_id`, [scope.orgId, scope.projectId]);
  return rows;
}

async function releasesFor(session: TenantSession, scope: ReleaseScope, batch: PilotBatchRow, members: Member[]) {
  const pilot = await latestPilotDecision(session, scope, batch.id);
  const validPilot = pilot?.choice === "submit_release_review" && batch.active && !batch.stopped
    && members.some(member => member.user_id === pilot.decidedBy)
    && pilot.evidence.digest === (await evidenceFor(session, scope, batch)).digest ? pilot : null;
  const { rows } = await session.query<ReportRow>(`
    SELECT p.delivery_code AS code, p.id AS "bindingId", v.id AS "artifactVersionId", v.version_number AS version,
           v.content_hash AS "contentHash", r.decided_at AS "acceptedAt"
      FROM project_delivery_pins p
      JOIN project_delivery_reviews r ON r.org_id = p.org_id AND r.pin_id = p.id AND r.decision = 'accepted'
      JOIN artifact_versions v ON v.org_id = p.org_id AND v.id = p.artifact_version_id
      JOIN artifacts a ON a.org_id = v.org_id AND a.id = v.artifact_id AND a.project_id = p.project_id
     WHERE p.org_id = $1 AND p.project_id = $2 AND p.superseded_at IS NULL
       AND p.delivery_code IN ('A11-T11','A19-T19') AND a.deleted_at IS NULL AND NOT a.confidential`, [scope.orgId, scope.projectId]);
  const candidate = rows.find(row => row.code === "A11-T11");
  const checklist = rows.find(row => row.code === "A19-T19" && validPilot && row.acceptedAt >= new Date(validPilot.decidedAt));
  const gaps: ReleaseOverview["gaps"] = [];
  if (!validPilot) gaps.push("pilot_not_ready");
  if (!candidate) gaps.push("candidate_not_accepted");
  if (!checklist) gaps.push("checklist_not_accepted");

  const itCandidates = validPilot ? members.filter(member => member.user_id !== scope.userId && member.user_id !== validPilot.decidedBy) : [];
  if (validPilot && !itCandidates.length) gaps.push("it_reviewer_missing");
  const toArtifact = ({ bindingId, artifactVersionId, version, contentHash }: ReportRow) => ({ bindingId, artifactVersionId, version, contentHash });
  const basis = validPilot && candidate && checklist ? {
    pilotDecisionId: validPilot.id, pilotEvidenceDigest: validPilot.evidence.digest,
    candidate: toArtifact(candidate), checklist: toArtifact(checklist),
  } : null;
  return {
    evidence: basis ? ReleaseEvidence.parse({ ...basis, digest: hash([batch.id, basis]) }) : null,
    business: validPilot?.decidedBy ?? null, itCandidates, gaps,
  };
}

async function lastPacket(session: TenantSession, scope: ReleaseScope, batchId: string) {
  const [row] = (await session.query<PacketRow>(`
    SELECT ${packetFields} FROM consulting_release_reviews
     WHERE org_id = $1 AND project_id = $2 AND batch_id = $3 ORDER BY recorded_at DESC, id DESC LIMIT 1`,
  [scope.orgId, scope.projectId, batchId])).rows;
  return row ? packetView(row) : null;
}

async function readSignoffs(session: TenantSession, scope: ReleaseScope, packet: ReleasePacket) {
  const { rows } = await session.query<SignoffRow>(`
    SELECT ${signoffFields} FROM consulting_release_signoffs
     WHERE org_id = $1 AND review_id = $2 ORDER BY signed_at, id`, [scope.orgId, packet.id]);
  return rows.map(signoffView);
}

function statusOf(packet: ReleasePacket | null, signoffs: ReleaseSignoff[], evidence: ReleaseEvidence | null, members: Member[]): ReleaseOverview["state"] {
  if (!packet) return "not_started";
  if (!evidence || packet.evidence.digest !== evidence.digest ||
      !members.some(row => row.user_id === packet.businessReviewerId) ||
      !members.some(row => row.user_id === packet.itReviewerId)) return "stale";
  if (Date.parse(packet.closesAt) <= Date.now()) return "expired";
  if (signoffs.some(row => row.decision === "return")) return "returned";
  return signoffs.length === 2 ? "authorized" : "awaiting_signoff";
}

type Evidence = FollowthroughEvent["evidence"][number];
type ApprovedEvidence = Evidence & { acceptedAt: Date };
const evidenceCodes = [...new Set(Object.values(followthroughDeliverables).flat())];
const eventFields = `id, sequence, request_id AS "requestId", action, actor_id AS "actorId", receipt_ref AS "receiptRef",
  receiver_id AS "receiverId", sample_count AS "sampleCount", decision, evidence, recorded_at AS "recordedAt"`;
type EventRow = Omit<FollowthroughEvent, "recordedAt"> & { recordedAt: Date };
const eventView = (row: EventRow) => FollowthroughEvent.parse({ ...row, recordedAt: row.recordedAt.toISOString() });
const required = (action: FollowthroughAction): readonly string[] =>
  (followthroughDeliverables as Partial<Record<FollowthroughAction, readonly string[]>>)[action] ?? [];

function emptyFollowthrough(): FollowthroughView {
  return { events: [], actions: [], receiverCandidates: [], missingDeliverables: [], evidenceChanged: false };
}

async function readFollowthrough(session: TenantSession, orgId: string, packetId: string) {
  const { rows } = await session.query<EventRow>(`SELECT ${eventFields} FROM consulting_release_followthrough
    WHERE org_id = $1 AND review_id = $2 ORDER BY sequence`, [orgId, packetId]);
  return rows.map(eventView);
}

async function approvedEvidence(session: TenantSession, scope: ReleaseScope) {
  const { rows } = await session.query<ApprovedEvidence>(`
    SELECT p.delivery_code AS code, p.id AS "bindingId", v.id AS "artifactVersionId", v.version_number AS version,
           v.content_hash AS "contentHash", r.decided_at AS "acceptedAt"
      FROM project_delivery_pins p
      JOIN project_delivery_reviews r ON r.org_id = p.org_id AND r.pin_id = p.id AND r.decision = 'accepted'
      JOIN artifact_versions v ON v.org_id = p.org_id AND v.id = p.artifact_version_id
      JOIN artifacts a ON a.org_id = v.org_id AND a.id = v.artifact_id AND a.project_id = p.project_id
     WHERE p.org_id = $1 AND p.project_id = $2 AND p.superseded_at IS NULL
       AND p.delivery_code = ANY($3::text[]) AND a.deleted_at IS NULL AND NOT a.confidential`,
  [scope.orgId, scope.projectId, evidenceCodes]);
  return new Map(rows.map(row => [row.code, row]));
}

const nextAfter: Partial<Record<FollowthroughAction, FollowthroughAction>> = {
  start: "stabilize", rollback: "verify_recovery", stabilize: "assign", assign: "takeover", takeover: "accept", accept: "review", review: "decide",
};

async function followthroughState(session: TenantSession, scope: ReleaseScope, packet: ReleasePacket, members: Member[], state: ReleaseOverview["state"]) {
  const events = await readFollowthrough(session, scope.orgId, packet.id);
  const evidence = events.length ? await approvedEvidence(session, scope) : new Map<string, ApprovedEvidence>();
  const latest = events.at(-1);
  const actor = members.find(member => member.user_id === scope.userId);
  const it = actor?.user_id === packet.itReviewerId;
  const business = actor?.user_id === packet.businessReviewerId;
  const owner = actor?.role === "owner";
  const receiver = events.find(event => event.action === "assign")?.receiverId;
  const receiverPresent = !receiver || members.some(member => member.user_id === receiver);
  const receiverCandidates = owner ? members.filter(member => member.role === "collaborator" &&
    member.user_id !== packet.itReviewerId && member.user_id !== packet.businessReviewerId).map(member => member.user_id) : [];
  const evidenceChanged = state === "stale" || !receiverPresent || events.some(event => event.evidence.some(item =>
    evidence.get(item.code)?.bindingId !== item.bindingId || evidence.get(item.code)?.contentHash !== item.contentHash));
  const opened = Date.now() >= Date.parse(packet.opensAt);
  const actions: FollowthroughAction[] = [];
  if (!latest && state === "authorized" && opened && it) actions.push("start");
  if (latest?.action === "start" && it) actions.push("pause");
  if (latest && it && latest.action !== "rollback" && latest.action !== "verify_recovery") actions.push("rollback");
  const next = latest && nextAfter[latest.action];
  const nextIsOwned = next === "assign" ? owner && receiverCandidates.length > 0
    : next === "takeover" || next === "review" ? actor?.user_id === receiver : business;
  const canAdvance = state === "authorized" || state === "expired";
  const missingDeliverables = next ? required(next).filter(code => {
    const pin = evidence.get(code);
    return !pin || !latest || pin.acceptedAt < new Date(latest.recordedAt);
  }) : [];
  if (next && nextIsOwned && !missingDeliverables.length &&
    (next === "verify_recovery" || (canAdvance && !evidenceChanged))) actions.push(next);
  return { view: { events, actions, receiverCandidates, missingDeliverables, evidenceChanged }, evidence };
}

async function appendFollowthrough(session: TenantSession, scope: ReleaseScope, packet: ReleasePacket,
  command: FollowthroughInput, state: Awaited<ReturnType<typeof followthroughState>>) {
  const receiver = command.action === "assign" ? command.receiverId : null;
  const sampleCount = command.action === "start" ? command.sampleCount : null;
  const decision = command.action === "decide" ? command.decision : null;
  const prior = state.view.events.find(event => event.requestId === command.requestId);
  if (prior) return prior.actorId === scope.userId && prior.action === command.action && prior.receiptRef === command.receiptRef &&
    prior.receiverId === receiver && prior.sampleCount === sampleCount && prior.decision === decision ? prior : "release_invalid" as const;
  if (!state.view.actions.includes(command.action)) return "release_prerequisite" as const;
  if ((sampleCount !== null && sampleCount > packet.firstWaveLimit) ||
      (receiver !== null && !state.view.receiverCandidates.includes(receiver)) ||
      (command.action === "rollback" && command.receiptRef !== packet.rollbackRef)) return "release_invalid" as const;
  const refs = required(command.action).map(code => {
    const { acceptedAt: _acceptedAt, ...pin } = state.evidence.get(code)!;
    return pin;
  });
  const [row] = (await session.query<EventRow>(`INSERT INTO consulting_release_followthrough
    (id, org_id, review_id, sequence, request_id, actor_id, action, receipt_ref, receiver_id, sample_count, decision, evidence)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${eventFields}`,
  [randomUUID(), scope.orgId, packet.id, state.view.events.length + 1, command.requestId, scope.userId, command.action,
   command.receiptRef, receiver, sampleCount, decision, JSON.stringify(refs)])).rows;
  if (!row) throw new Error("CONSULTING_FOLLOWTHROUGH_NOT_RECORDED");
  return eventView(row);
}

export class PgConsultingRelease implements ConsultingRelease {
  constructor(private readonly db: DatabasePort, private readonly auth: AuthorizeDeps) {}

  private access(scope: ReleaseScope) {
    return authorize(this.auth, { orgId: scope.orgId, userId: scope.userId, projectId: scope.projectId,
      object: { kind: "project", id: scope.projectId }, action: "read.published" });
  }

  async overview(scope: ReleaseScope): Promise<ReleaseOverview | null> {
    const access = await this.access(scope);
    if (!access.allowed) return null;
    const result = await this.db.withTenant(scope.orgId, async session => {
      const batch = await findBatch(session, scope);
      if (!batch) {
        if (scope.batchId || !await checkRoster(session, scope)) return null;
        const empty: ReleaseOverview = {
          followthrough: emptyFollowthrough(), batch: null, evidence: null, gaps: ["pilot_not_ready"], itCandidates: [], canOpen: false,
          viewerRole: null, packet: null, signoffs: [], history: [], state: "not_started",
        };
        return guard({ kind: "project", id: scope.projectId }, empty);
      }
      const members = await roster(session, scope);
      const basis = await releasesFor(session, scope, batch, members);
      const packet = await lastPacket(session, scope, batch.id);
      const signoffs = packet ? await readSignoffs(session, scope, packet) : [];
      const history = [];
      if (packet) {
        const { rows } = await session.query<PacketRow>(`
          SELECT ${packetFields} FROM consulting_release_reviews
           WHERE org_id = $1 AND project_id = $2 AND batch_id = $3 AND id <> $4
           ORDER BY recorded_at DESC, id DESC`, [scope.orgId, scope.projectId, batch.id, packet.id]);
        for (const row of rows) {
          const previous = packetView(row);
          history.push({ packet: previous, signoffs: await readSignoffs(session, scope, previous),
            followthrough: await readFollowthrough(session, scope.orgId, previous.id) });
        }
      }
      const isOwner = members.some(row => row.user_id === scope.userId && row.role === "owner");
      const state = statusOf(packet, signoffs, basis.evidence, members);
      const followthrough = packet ? (await followthroughState(session, scope, packet, members, state)).view : emptyFollowthrough();
      const lastEvent = followthrough.events.at(-1);
      const canReplace = !lastEvent || lastEvent.action === "verify_recovery" || lastEvent.action === "decide";
      const view: ReleaseOverview = {
        followthrough,
        batch: { id: batch.id, queue: batch.queue, sampleLimit: batch.sample_limit },
        evidence: basis.evidence, gaps: basis.gaps,
        itCandidates: isOwner ? basis.itCandidates.map(row => ({ userId: row.user_id })) : [],
        canOpen: canReplace && isOwner && basis.business !== scope.userId && basis.gaps.length === 0,
        viewerRole: packet?.businessReviewerId === scope.userId ? "business" : packet?.itReviewerId === scope.userId ? "it" : null,
        packet, signoffs, history, state,
      };
      return guard({ kind: "project", id: scope.projectId }, view);
    });
    if (!result) return null;
    const out = discloseDecided(result, access);
    return isDisclosed(out) ? out.payload : null;
  }

  async open(scope: ReleaseScope & { batchId: string }, input: ReleasePacketInput): ReturnType<ConsultingRelease["open"]> {
    const access = await this.access(scope);
    if (!access.allowed) return "release_not_found";
    const result = await this.db.withTenant(scope.orgId, async session => {
      if (!await lockProject(session, scope)) return "release_not_found" as const;
      const batch = await findBatch(session, scope);
      if (!batch) return "release_not_found" as const;
      const members = await roster(session, scope);
      if (!members.some(row => row.user_id === scope.userId && row.role === "owner")) return "release_forbidden" as const;
      const basis = await releasesFor(session, scope, batch, members);
      if (!basis.evidence || !basis.business) return "release_prerequisite" as const;
      if (input.evidenceDigest !== basis.evidence.digest) return "release_stale" as const;
      if (scope.userId === basis.business || !basis.itCandidates.some(row => row.user_id === input.itReviewerId)) return "release_forbidden" as const;
      if (input.firstWaveLimit > batch.sample_limit) return "release_invalid" as const;
      if (Date.parse(input.closesAt) <= Date.now()) return "release_window_closed" as const;
      const coordinate = [basis.evidence.digest, scope.userId, basis.business, input.itReviewerId, input.firstWaveLimit,
        new Date(input.opensAt).toISOString(), new Date(input.closesAt).toISOString(), input.rollbackRef];
      const packetDigest = hash(coordinate);
      const ref = { kind: "project", id: scope.projectId } as const;
      const previous = await lastPacket(session, scope, batch.id);
      if (previous?.packetDigest === packetDigest) return guard(ref, previous);
      if (previous) {
        const last = (await readFollowthrough(session, scope.orgId, previous.id)).at(-1);
        if (last && last.action !== "verify_recovery" && last.action !== "decide") return "release_prerequisite" as const;
      }
      const [row] = (await session.query<PacketRow>(`
        INSERT INTO consulting_release_reviews (
          id, org_id, project_id, batch_id, packet_digest, evidence, opened_by, business_reviewer_id, it_reviewer_id,
          queue, first_wave_limit, opens_at, closes_at, rollback_ref
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING ${packetFields}`,
      [randomUUID(), scope.orgId, scope.projectId, batch.id, packetDigest, JSON.stringify(basis.evidence), scope.userId, basis.business,
       input.itReviewerId, batch.queue, input.firstWaveLimit, input.opensAt, input.closesAt, input.rollbackRef])).rows;
      if (!row) throw new Error("CONSULTING_RELEASE_PACKET_NOT_RECORDED");
      return guard(ref, packetView(row));
    });
    if (typeof result === "string") return result;
    const out = discloseDecided(result, access);
    return isDisclosed(out) ? out.payload : "release_not_found";
  }

  async followthrough(scope: ReleaseScope & { batchId: string; packetId: string }, input: FollowthroughInput): ReturnType<ConsultingRelease["followthrough"]> {
    const access = await this.access(scope);
    if (!access.allowed) return "release_not_found";
    const result = await this.db.withTenant(scope.orgId, async session => {
      if (!await lockProject(session, scope)) return "release_not_found" as const;
      const batch = await findBatch(session, scope);
      if (!batch) return "release_not_found" as const;
      const packet = await lastPacket(session, scope, batch.id);
      if (!packet || packet.id !== scope.packetId || packet.packetDigest !== input.packetDigest) return "release_stale" as const;
      const members = await roster(session, scope);
      if (!members.some(member => member.user_id === scope.userId)) return "release_forbidden" as const;
      const basis = await releasesFor(session, scope, batch, members);
      const signoffs = await readSignoffs(session, scope, packet);
      const state = await followthroughState(session, scope, packet, members, statusOf(packet, signoffs, basis.evidence, members));
      const event = await appendFollowthrough(session, scope, packet, input, state);
      return typeof event === "string" ? event : guard({ kind: "project", id: scope.projectId }, event);
    });
    if (typeof result === "string") return result;
    const out = discloseDecided(result, access);
    return isDisclosed(out) ? out.payload : "release_not_found";
  }

  async sign(scope: ReleaseScope & { batchId: string; packetId: string }, input: ReleaseSignoffInput): ReturnType<ConsultingRelease["sign"]> {
    const access = await this.access(scope);
    if (!access.allowed) return "release_not_found";
    const result = await this.db.withTenant(scope.orgId, async session => {
      if (!await lockProject(session, scope)) return "release_not_found" as const;
      const batch = await findBatch(session, scope);
      if (!batch) return "release_not_found" as const;
      const packet = await lastPacket(session, scope, batch.id);
      if (!packet || packet.id !== scope.packetId || packet.packetDigest !== input.packetDigest) return "release_stale" as const;
      const role = packet.businessReviewerId === scope.userId ? "business" : packet.itReviewerId === scope.userId ? "it" : null;
      if (!role) return "release_forbidden" as const;
      const members = await roster(session, scope);
      const basis = await releasesFor(session, scope, batch, members);
      const previous = await readSignoffs(session, scope, packet);
      const state = statusOf(packet, previous, basis.evidence, members);
      if (state === "stale") return "release_stale" as const;
      if (state === "expired") return "release_window_closed" as const;
      const ref = { kind: "project", id: scope.projectId } as const;
      const signed = previous.find(row => row.role === role);
      const reason = input.reason || null;
      if (signed) return signed.decision === input.decision && signed.reason === reason ? guard(ref, signed) : "release_already_signed" as const;
      if (state !== "awaiting_signoff") return "release_prerequisite" as const;
      const [row] = (await session.query<SignoffRow>(`
        INSERT INTO consulting_release_signoffs (id, org_id, review_id, role, actor_id, decision, reason)
        VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${signoffFields}`,
      [randomUUID(), scope.orgId, packet.id, role, scope.userId, input.decision, reason])).rows;
      if (!row) throw new Error("CONSULTING_RELEASE_SIGNOFF_NOT_RECORDED");
      return guard(ref, signoffView(row));
    });
    if (typeof result === "string") return result;
    const out = discloseDecided(result, access);
    return isDisclosed(out) ? out.payload : "release_not_found";
  }
}

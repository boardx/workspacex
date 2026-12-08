import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { operations } from "@repo/contracts/consulting-pilot";
import { operations as ReleaseOps } from "@repo/contracts/consulting-release";
import { closeAppDeterministically } from "../support/close-app";
import { asOwner, resetOrgs } from "../support/db";
import { seedWorkflowOrg, WF03_ADMIN } from "./wf03-fixtures";
import { as, startWorkflowApp, type Wf03App } from "./wf03-http";

const ORG = "org-pilot-event-ledger";
const OWNER = "u-pilot-event-owner";
const REVIEWER = "u-pilot-event-reviewer";
const IT = "u-pilot-event-it";
const CUSTOMER = "u-pilot-event-customer";
const PROJECT = "prj-pilot-events";
const ARTIFACT = "artifact-pilot-events";
const VERSION = "version-pilot-events";
const PIN = "pin-pilot-events";
const BATCH = "batch-pilot-events";
const hash = "a".repeat(64);
const read = operations.ledger.path.replace(":projectId", PROJECT);
const write = operations.recordEvent.path.replace(":projectId", PROJECT).replace(":batchId", BATCH);
const intake = (sampleId: string, risk = "routine", policyRef: string | null = "POL-V1") =>
  ({ action: "register", sampleId, risk, policyRef });

describe("A17 isolated pilot event ledger (HTTP and PostgreSQL)", () => {
  let app: Wf03App;
  beforeAll(async () => { app = await startWorkflowApp(); }, 120_000);
  afterAll(async () => {
    await resetOrgs(ORG);
    await closeAppDeterministically(app?.app);
  });
  beforeEach(async () => {
    await resetOrgs(ORG);
    await seedWorkflowOrg(ORG, [{ userId: OWNER }, { userId: REVIEWER }, { userId: IT }, { userId: CUSTOMER }], "agent-pilot-events");
    await asOwner(async client => {
      await client.query("INSERT INTO projects (id,org_id,name,kind) VALUES ($1,$2,'Isolated pilot','general')", [PROJECT, ORG]);
      await client.query("INSERT INTO general_projects (id,org_id) VALUES ($1,$2)", [PROJECT, ORG]);
      await client.query(`INSERT INTO general_project_members (org_id,project_id,user_id,role)
        VALUES ($1,$2,$3,'owner'), ($1,$2,$4,'collaborator'), ($1,$2,$5,'collaborator'), ($1,$2,$6,'collaborator')`, [ORG, PROJECT, OWNER, REVIEWER, IT, CUSTOMER]);
      await client.query(`INSERT INTO artifacts (id,org_id,project_id,source,title,created_by,synthesized)
        VALUES ($1,$2,$3,'upload','A16 authorization',$4,false)`, [ARTIFACT, ORG, PROJECT, OWNER]);
      await client.query(`INSERT INTO artifact_versions (id,org_id,artifact_id,version_number,object_storage_key,content_hash,mime,size_bytes,pinned_by)
        VALUES ($1,$2,$3,1,'test-original',$4,'text/plain',20,$5)`, [VERSION, ORG, ARTIFACT, hash, OWNER]);
      await client.query(`INSERT INTO project_delivery_pins (id,org_id,project_id,delivery_code,artifact_version_id,created_by)
        VALUES ($1,$2,$3,'A16-T16',$4,$5)`, [PIN, ORG, PROJECT, VERSION, OWNER]);
      await client.query(`INSERT INTO consulting_pilot_batches (
          id,org_id,project_id,pin_id,origin_run_id,queue,sample_limit,approved_by,artifact_version_id,source_sha256
        ) VALUES ($1,$2,$3,$4,'test-run','CS-LOW',2,$5,$6,$7)`, [BATCH, ORG, PROJECT, PIN, REVIEWER, VERSION, hash]);
    });
  });

  it("serializes concurrent registrations at the batch cap and replays identical submissions", async () => {
    const owner = as(app, OWNER, ORG);
    const replies = await Promise.all(["SYN-01", "SYN-02", "SYN-03"].map(sample => owner.post(write, intake(sample))));
    expect(replies.map(reply => reply.status).sort()).toEqual([201, 201, 409]);
    const first = operations.recordEvent.out.parse(replies.find(reply => reply.status === 201)!.body);
    expect((await owner.post(write, intake(first.sampleId))).body).toEqual(first);
    expect((await owner.post(write, intake(first.sampleId, "high"))).body).toMatchObject({ reasonCode: "pilot_sample_conflict" });
    const ledger = operations.ledger.out.parse((await owner.get(read)).body);
    expect(ledger.events).toHaveLength(2);
    expect(ledger.batch).toMatchObject({ id: BATCH, canReview: false });
  });

  it("keeps manual routing separate, denies non-reviewers, and preserves a historical ledger after repinning", async () => {
    const owner = as(app, OWNER, ORG);
    const reviewer = as(app, REVIEWER, ORG);
    const outsider = as(app, WF03_ADMIN, ORG);
    expect((await outsider.get(read)).status).toBe(404);
    expect((await outsider.post(write, intake("SYN-03"))).status).toBe(404);

    const registered = await owner.post(write, intake("SYN-01", "routine", null));
    expect(registered.body).toMatchObject({ kind: "manual_required", reason: "missing_policy" });
    const denied = await reviewer.post(write, { action: "confirm_draft", sampleId: "SYN-01", resolutionRef: "REV-01" });
    expect(denied.status).toBe(409);
    expect((await owner.post(write, { action: "close_manual", sampleId: "SYN-01", resolutionRef: "REF-01" })).status).toBe(403);

    const manual = { action: "close_manual", sampleId: "SYN-01", resolutionRef: "MAN-01" };
    const resolved = await reviewer.post(write, manual);
    expect(resolved.status).toBe(201);
    expect(resolved.body).toMatchObject({ kind: "manual_closed", actorId: REVIEWER });
    expect((await reviewer.post(write, manual)).body).toEqual(resolved.body);
    await asOwner(client => client.query("UPDATE project_delivery_pins SET superseded_at = now() WHERE id = $1", [PIN]));
    expect((await owner.post(write, intake("SYN-02", "high"))).body).toMatchObject({ reasonCode: "pilot_batch_changed" });
    const history = await reviewer.get(`${read}?batchId=${BATCH}`);
    expect(history.status).toBe(200);
    expect(operations.ledger.out.parse(history.body)).toMatchObject({
      batch: { active: false, canRegister: false, canReview: false },
      events: [{ kind: "manual_required" }, { kind: "manual_closed" }],
    });
  });

  it("ties A18 decisions to the current evidence and closes the batch when stopped", async () => {
    const owner = as(app, OWNER, ORG);
    const reviewer = as(app, REVIEWER, ORG);
    const assessmentPath = operations.assessment.path.replace(":projectId", PROJECT);
    const decisionPath = operations.decide.path.replace(":projectId", PROJECT).replace(":batchId", BATCH);
    const load = async () => operations.assessment.out.parse((await reviewer.get(assessmentPath)).body);
    const empty = await load();
    expect(empty.releaseReviewGaps).toEqual(["samples_missing", "report_not_accepted"]);
    expect((await reviewer.post(decisionPath, {
      choice: "submit_release_review", reason: "Test advance", evidenceDigest: empty.evidence!.digest,
    })).body).toMatchObject({ reasonCode: "pilot_release_review_blocked" });

    await owner.post(write, intake("SYN-01"));
    expect((await reviewer.post(decisionPath, {
      choice: "collect_evidence", reason: "Old snapshot", evidenceDigest: empty.evidence!.digest,
    })).body).toMatchObject({ reasonCode: "pilot_evidence_changed" });
    const open = await load();
    expect(open.evidence).toMatchObject({ registered: 1, pending: 1 });
    expect((await owner.post(decisionPath, {
      choice: "collect_evidence", reason: "Owner cannot decide", evidenceDigest: open.evidence!.digest,
    })).status).toBe(403);
    const hold = await reviewer.post(decisionPath, {
      choice: "collect_evidence", reason: "Need review and evidence", evidenceDigest: open.evidence!.digest,
    });
    expect(hold.status).toBe(201);

    await reviewer.post(write, { action: "confirm_draft", sampleId: "SYN-01", resolutionRef: "REV-01" });
    await asOwner(async client => {
      await client.query(`INSERT INTO project_delivery_pins (id,org_id,project_id,delivery_code,artifact_version_id,created_by)
        VALUES ('pin-pilot-outcomes',$1,$2,'A18-T18',$3,$4)`, [ORG, PROJECT, VERSION, OWNER]);
      await client.query(`INSERT INTO project_delivery_reviews (pin_id,org_id,reviewer_id,requested_by,decision,decided_at)
        VALUES ('pin-pilot-outcomes',$1,$2,$3,'accepted',now())`, [ORG, REVIEWER, OWNER]);
    });
    const assessed = await load();
    expect(assessed.releaseReviewGaps).toEqual([]);
    expect(assessed.evidence).toMatchObject({ pending: 0, draftsConfirmed: 1, report: { bindingId: "pin-pilot-outcomes" } });
    const advance = { choice: "submit_release_review", reason: "Review readiness only", evidenceDigest: assessed.evidence!.digest };
    const recorded = await reviewer.post(decisionPath, advance);
    expect(recorded.status).toBe(201);
    expect(operations.decide.out.parse(recorded.body).evidence).toEqual(assessed.evidence);
    expect((await reviewer.post(decisionPath, advance)).body).toEqual(recorded.body);

    expect((await owner.post(write, intake("SYN-02", "high"))).status).toBe(201);
    const changed = await load();
    expect(changed.releaseReviewGaps).toEqual(["dispositions_open", "report_not_accepted"]);
    expect(changed.evidence?.report).toBeNull();
    expect(changed.decisions[0]?.evidence.report?.bindingId).toBe("pin-pilot-outcomes");
    expect((await reviewer.post(decisionPath, {
      choice: "stop", reason: "Old snapshot", evidenceDigest: assessed.evidence!.digest,
    })).body).toMatchObject({ reasonCode: "pilot_evidence_changed" });
    const stop = { choice: "stop", reason: "Close the isolated pilot", evidenceDigest: changed.evidence!.digest };
    expect((await reviewer.post(decisionPath, stop)).status).toBe(201);
    expect((await owner.post(write, intake("SYN-02"))).body).toMatchObject({ reasonCode: "pilot_batch_stopped" });
    const history = await load();
    expect(history.batch).toMatchObject({ stopped: true, canDecide: false });
    expect(history.decisions.map(row => row.choice)).toEqual(["stop", "submit_release_review", "collect_evidence"]);
    expect(history.decisions[2]!.evidence.pending).toBe(1);
  });

  it("carries a jointly signed release through independent handoffs and preserves evidence after rollback", async () => {
    const owner = as(app, OWNER, ORG);
    const business = as(app, REVIEWER, ORG);
    const itReviewer = as(app, IT, ORG);
    const customer = as(app, CUSTOMER, ORG);
    const outsider = as(app, WF03_ADMIN, ORG);
    const releasePath = ReleaseOps.overview.path.replace(":projectId", PROJECT);
    const openPath = ReleaseOps.open.path.replace(":projectId", PROJECT).replace(":batchId", BATCH);
    const signPath = (id: string) => ReleaseOps.sign.path
      .replace(":projectId", PROJECT).replace(":batchId", BATCH).replace(":packetId", id);
    const prep = {
      itReviewerId: IT, firstWaveLimit: 1, rollbackRef: "R01",
      opensAt: new Date(Date.now() + 5 * 60_000).toISOString(), closesAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    };
    expect((await outsider.get(releasePath)).status).toBe(404);
    expect((await owner.post(openPath, { ...prep, evidenceDigest: hash })).status).toBe(409);

    await owner.post(write, intake("SYN-01"));
    await business.post(write, { action: "confirm_draft", sampleId: "SYN-01", resolutionRef: "RES-01" });
    async function acceptPin(id: string, code: string) {
      await asOwner(async client => {
        await client.query(`INSERT INTO project_delivery_pins (id,org_id,project_id,delivery_code,artifact_version_id,created_by)
          VALUES ($1,$2,$3,$4,$5,$6)`, [id, ORG, PROJECT, code, VERSION, OWNER]);
        await client.query(`INSERT INTO project_delivery_reviews (pin_id,org_id,reviewer_id,requested_by,decision,decided_at)
          VALUES ($1,$2,$3,$4,'accepted',now())`, [id, ORG, REVIEWER, OWNER]);
      });
    }
    await acceptPin("pin-a19-outcomes", "A18-T18");
    const assessmentPath = operations.assessment.path.replace(":projectId", PROJECT);
    const decisionPath = operations.decide.path.replace(":projectId", PROJECT).replace(":batchId", BATCH);
    const assessment = operations.assessment.out.parse((await business.get(assessmentPath)).body);
    expect((await business.post(decisionPath, {
      choice: "submit_release_review", reason: "Ready for release assessment", evidenceDigest: assessment.evidence!.digest,
    })).status).toBe(201);
    await acceptPin("pin-a19-candidate", "A11-T11");
    await acceptPin("pin-a19-checklist", "A19-T19");
    const ready = ReleaseOps.overview.out.parse((await owner.get(releasePath)).body);
    expect(ready.gaps).toEqual([]);
    const form = { ...prep, evidenceDigest: ready.evidence!.digest };
    expect((await owner.post(openPath, { ...form, itReviewerId: REVIEWER })).status).toBe(403);
    expect((await owner.post(openPath, { ...form, firstWaveLimit: 3 })).status).toBe(400);
    const original = ReleaseOps.open.out.parse((await owner.post(openPath, form)).body);
    expect((await owner.post(openPath, form)).body).toEqual(original);
    expect((await owner.post(signPath(original.id), { packetDigest: original.packetDigest, decision: "approve" })).status).toBe(403);

    const firstBusiness = await business.post(signPath(original.id), { packetDigest: original.packetDigest, decision: "approve" });
    expect(firstBusiness.status).toBe(201);
    expect(ReleaseOps.overview.out.parse((await owner.get(releasePath)).body).state).toBe("awaiting_signoff");
    const amended = ReleaseOps.open.out.parse((await owner.post(openPath, { ...form, rollbackRef: "R02",
      opensAt: new Date(Date.now() - 60_000).toISOString(),
    })).body);
    expect(amended.id).not.toBe(original.id);
    expect((await itReviewer.post(signPath(original.id), { packetDigest: original.packetDigest, decision: "approve" })).body)
      .toMatchObject({ reasonCode: "release_stale" });
    const sign = { packetDigest: amended.packetDigest, decision: "approve" };
    expect((await business.post(signPath(amended.id), sign)).status).toBe(201);
    const signed = await itReviewer.post(signPath(amended.id), sign);
    expect(signed.status).toBe(201);
    expect((await itReviewer.post(signPath(amended.id), sign)).body).toEqual(signed.body);
    const authorized = ReleaseOps.overview.out.parse((await owner.get(releasePath)).body);
    expect(authorized.state).toBe("authorized");
    expect(authorized.signoffs.map(row => row.actorId)).toEqual([REVIEWER, IT]);
    expect(authorized.history[0]).toMatchObject({ packet: { id: original.id }, signoffs: [{ actorId: REVIEWER }] });

    const eventPath = ReleaseOps.followthrough.path.replace(":projectId", PROJECT).replace(":batchId", BATCH).replace(":packetId", amended.id);
    const input = (action: string, extra?: object) => ({
      action, packetDigest: amended.packetDigest, receiptRef: "ISOLATED-RECEIPT", requestId: randomUUID(), ...extra,
    });
    expect((await owner.post(eventPath, input("start", { sampleCount: 1 }))).status).toBe(409);
    expect((await itReviewer.post(eventPath, input("start", { sampleCount: 2 }))).status).toBe(400);
    expect((await outsider.post(eventPath, input("start", { sampleCount: 1 }))).status).toBe(404);
    const start = input("start", { sampleCount: 1 });
    const started = await itReviewer.post(eventPath, start);
    expect(started.status).toBe(201);
    expect((await itReviewer.post(eventPath, start)).body).toEqual(started.body);
    expect((await owner.post(openPath, { ...form, rollbackRef: "BLOCKED" })).status).toBe(409);
    expect((await business.post(eventPath, input("stabilize"))).status).toBe(409);
    await acceptPin("pin-a20-timeline", "A20-T20");
    expect((await business.post(eventPath, input("stabilize"))).body).toMatchObject({
      sequence: 2, evidence: [{ code: "A20-T20", bindingId: "pin-a20-timeline" }],
    });
    expect((await owner.post(eventPath, input("assign", { receiverId: REVIEWER }))).status).toBe(400);
    expect((await owner.post(eventPath, input("assign", { receiverId: CUSTOMER }))).status).toBe(201);
    await acceptPin("pin-a21-manual", "A21-T21");
    expect((await business.post(eventPath, input("takeover"))).status).toBe(409);
    expect((await customer.post(eventPath, input("takeover"))).status).toBe(201);
    await acceptPin("pin-a22-acceptance", "A22-T22");
    await acceptPin("pin-a22-assets", "A22-D03");
    expect((await business.post(eventPath, input("accept"))).status).toBe(201);
    await acceptPin("pin-a23-value", "A23-T23");
    await acceptPin("pin-a23-blueprint", "A23-S02");
    expect((await customer.post(eventPath, input("review"))).status).toBe(201);
    await acceptPin("pin-a24-proposal", "A24-T24");
    await acceptPin("pin-a24-decision", "A24-D03");
    expect((await business.post(eventPath, input("decide", { decision: "hold" }))).status).toBe(201);
    const complete = ReleaseOps.overview.out.parse((await customer.get(releasePath)).body);
    expect(complete.followthrough.events.map(event => event.action)).toEqual(["start", "stabilize", "assign", "takeover", "accept", "review", "decide"]);
    expect(complete.followthrough.events.at(-1)).toMatchObject({ decision: "hold", evidence: [{ code: "A24-T24" }, { code: "A24-D03" }] });

    await owner.post(write, intake("SYN-02", "high"));
    expect((await itReviewer.post(eventPath, input("rollback", { receiptRef: "WRONG" }))).status).toBe(400);
    expect((await itReviewer.post(eventPath, input("rollback", { receiptRef: "R02" }))).status).toBe(201);
    expect((await business.post(eventPath, input("verify_recovery"))).status).toBe(409);
    await asOwner(client => client.query("UPDATE project_delivery_pins SET superseded_at = now() WHERE id = 'pin-a20-timeline'"));
    await acceptPin("pin-a20-recovery", "A20-T20");
    expect((await business.post(eventPath, input("verify_recovery"))).status).toBe(201);
    const stale = ReleaseOps.overview.out.parse((await owner.get(releasePath)).body);
    expect(stale.state).toBe("stale");
    expect(stale.signoffs).toHaveLength(2);
    expect(stale.followthrough.events.at(-1)).toMatchObject({ action: "verify_recovery", evidence: [{ bindingId: "pin-a20-recovery" }] });
    expect(stale.followthrough.actions).toEqual([]);
  });
});

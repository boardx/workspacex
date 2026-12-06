import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { operations } from "@repo/contracts/consulting-pilot";
import { closeAppDeterministically } from "../support/close-app";
import { asOwner, resetOrgs } from "../support/db";
import { seedWorkflowOrg, WF03_ADMIN } from "./wf03-fixtures";
import { as, startWorkflowApp, type Wf03App } from "./wf03-http";

const ORG = "org-pilot-event-ledger";
const OWNER = "u-pilot-event-owner";
const REVIEWER = "u-pilot-event-reviewer";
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
    await seedWorkflowOrg(ORG, [{ userId: OWNER }, { userId: REVIEWER }], "agent-pilot-events");
    await asOwner(async client => {
      await client.query("INSERT INTO projects (id,org_id,name,kind) VALUES ($1,$2,'Isolated pilot','general')", [PROJECT, ORG]);
      await client.query("INSERT INTO general_projects (id,org_id) VALUES ($1,$2)", [PROJECT, ORG]);
      await client.query(`INSERT INTO general_project_members (org_id,project_id,user_id,role)
        VALUES ($1,$2,$3,'owner'), ($1,$2,$4,'collaborator')`, [ORG, PROJECT, OWNER, REVIEWER]);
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
});

import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, it, expect } from "vitest";
import { readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { AidtStagesService } from "../../src/application/aidt-stages/service";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgAidtStageRepository } from "../../src/infrastructure/aidt-stages/pg-aidt-stage-repository";
import { asApp, ensureDatabase, migrateOnce } from "../support/db";
import { createBridgePgFixture } from "../aidt-run-context/support/real-pg-fixture";

let db: PgDatabase;
beforeAll(async () => { ensureDatabase(); await migrateOnce(); db = new PgDatabase(appConfig()); });
afterAll(async () => { await db?.close(); });

it("persists one shared review across independent connections, serialized writers and tenant isolation", async () => {
  const f = await createBridgePgFixture(db);
  try {
    const id = randomUUID();
    await f.save(1, { ["problemEntity:" + id]: JSON.stringify({ id, title: "实际访谈计划", archived: false }) });
    const other = new AidtStagesService(new PgAidtStageRepository(db), () => true);
    const proposal = { action: "propose", fieldId: "people", expectedRevision: 0, operationId: randomUUID(), value: "参加晚班实训的学生" } as const;
    const writes = await Promise.allSettled([
      f.stages.guide(f.actor, 1, id, proposal),
      other.guide(f.owner, 1, id, { ...proposal, operationId: randomUUID(), value: "晚班教师" }),
    ]);
    expect(writes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(writes.find(result => result.status === "rejected")).toMatchObject({ reason: { reasonCode: "AIDT_STAGE_REVISION_CONFLICT" } });
    const pending = await other.guide(f.owner, 1, id);
    expect(pending).toMatchObject({ revision: 1, phase: "reviewing", confirmed: {} });
    const confirm = { action: "confirm", fieldId: "people", operationId: randomUUID(), expectedRevision: 1 } as const;
    const saved = await other.guide(f.owner, 1, id, confirm);
    expect(await other.guide(f.owner, 1, id, confirm)).toEqual(saved);
    const stage = (await f.stages.get(f.actor, 1)).stage!;
    expect(readAidtGuideMaterials(stage, 1, id)).toEqual({ people: pending.proposal!.value });
    expect(JSON.parse(stage.content.draft.fields["problemDraft:" + id]!).people).toBe(pending.proposal!.value);
    await expect(other.guide({ ...f.actor, projectId: f.privateProjectId }, 1, id)).rejects.toMatchObject({ reasonCode: "AIDT_STAGE_NOT_FOUND" });
    const leaked = await asApp(f.otherOrgId, s => s.query("SELECT revision FROM aidt_guide_revisions WHERE project_id=$1", [f.projectId]));
    expect(leaked.rows).toHaveLength(0);
  } finally { await f.cleanup(); }
});

import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { materializeArtifact } from "../../src/application/artifact/materialize-artifact";
import type { StageExecution } from "../../src/application/workflow/run-instance";
import { w002NotesIntake } from "../../src/application/workflow/w002-notes-intake";
import { toOrgId } from "../../src/domain/org-id";
import { PgArtifactRepository } from "../../src/infrastructure/artifact/pg-artifact-repository";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { FsObjectStore } from "../../src/infrastructure/storage/fs-object-store";
import { PgProjectSourceReader } from "../../src/infrastructure/work-content/pg-project-source-reader";
import { PgWorkflowStageOutputStore } from "../../src/infrastructure/workflow/pg-workflow-event-store";
import { PgWorkflowInstanceRepository } from "../../src/infrastructure/workflow/pg-workflow-instance-repository";
import { addProjectMember, asOwner, migrateOnce, resetOrgs } from "../support/db";
import { seedWorkflowOrg } from "./wf03-fixtures";
import { seedWf04Instance } from "./wf04-fixtures";

const orgId = "org-w002-intake";
const projectId = `proj-${orgId}`;
const author = "user-w002-intake-author";
const outsider = "user-w002-intake-outsider";
const agentId = "agent-w002-intake";
const firstInstance = "wi-w002-intake-author";
const foreignInstance = "wi-w002-intake-outsider";

it("reopens exact accepted source metadata in PostgreSQL and saves nothing on stale or foreign sources", async () => {
  await migrateOnce();
  const db = new PgDatabase(appConfig());
  const root = await mkdtemp(join(tmpdir(), "w002-intake-"));
  try {
    await resetOrgs(orgId);
    await seedWorkflowOrg(orgId, [{ userId: author }, { userId: outsider }], agentId);
    await addProjectMember(orgId, projectId, author, "member", null, false);
    for (const [instanceId, userId] of [[firstInstance, author], [foreignInstance, outsider]]) {
      await seedWf04Instance(orgId, instanceId!, {
        key: "meeting-to-actions", initiatorUserId: userId!, agentId, agentVersionId: `${agentId}-v1`,
      });
    }
    const files = { repo: new PgArtifactRepository(db), store: new FsObjectStore(root), ids: { next: () => randomUUID() } };
    const upload = (line: string, artifactId?: string) => materializeArtifact(files, {
      orgId: toOrgId(orgId), projectId, artifactId, source: "upload", title: "Synthetic meeting",
      actorId: author, parts: { original: Buffer.from(line) },
    });
    const source = await upload("COMMIT D2 | Confirm inventory.");
    const execFor = (instanceId: string): StageExecution => ({
      instanceId, stageId: "intake", attempt: 1, pinnedSkills: [], approval: null,
      lease: { orgId, instanceId, holder: "fixture-worker", epoch: 1 },
      input: { kind: "manual", projectId, material: {
        kind: "notes", fileId: source.artifactId, fileVersionId: source.versionId, expectedSha256: source.contentHash,
      } },
    });
    const intake = w002NotesIntake({
      instances: new PgWorkflowInstanceRepository(db),
      sources: new PgProjectSourceReader(db, files.store),
    });
    const stageStore = new PgWorkflowStageOutputStore(db);
    const result = await intake(execFor(firstInstance));
    const stored = await stageStore.put(orgId, firstInstance, {
      stageId: "intake", attempt: 1, outputId: "out-w002-notes-source", ...result,
    });
    expect(stored.created).toBe(true);
    const reopened = await new PgWorkflowStageOutputStore(db).find(orgId, firstInstance, "intake", 1);
    expect(reopened).toEqual(stored.row);
    expect(reopened?.content).toEqual({ status: "material_ready", materialKind: "notes", source: {
      projectId, artifactId: source.artifactId, versionId: source.versionId, sha256: source.contentHash,
    } });
    expect(JSON.stringify(reopened)).not.toContain("Confirm inventory");
    await expect(intake(execFor(foreignInstance))).rejects.toThrow("W002_NOTES_MATERIAL_REJECTED");
    expect(await stageStore.find(orgId, foreignInstance, "intake", 1)).toBeNull();

    const replacement = await upload("PROPOSAL D3 | Revisit inventory.", source.artifactId);
    await expect(intake({ ...execFor(firstInstance), attempt: 2 })).rejects.toThrow("W002_NOTES_MATERIAL_REJECTED");
    expect(await stageStore.find(orgId, firstInstance, "intake", 2)).toBeNull();
    expect(await stageStore.find(orgId, firstInstance, "intake", 1)).toEqual(reopened);
    const counts = await asOwner(c => c.query(
      `SELECT (SELECT count(*)::int FROM workflow_receipts WHERE org_id=$1) AS receipts,
              (SELECT count(*)::int FROM tasks WHERE org_id=$1) AS tasks,
              (SELECT count(*)::int FROM workflow_stage_outputs WHERE org_id=$1) AS stage_outputs`, [orgId],
    ));
    expect(counts.rows[0]).toEqual({ receipts: 0, tasks: 0, stage_outputs: 1 });

    if (process.env.W002_INTAKE_EVIDENCE) {
      await writeFile(process.env.W002_INTAKE_EVIDENCE, JSON.stringify({
        reopened, replacementVersion: replacement.versionId,
        rejected: ["same-org nonmember", "source superseded"], counts: counts.rows[0],
      }, null, 2) + "\n");
    }
  } finally {
    await resetOrgs(orgId);
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
});

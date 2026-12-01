import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page } from "@playwright/test";
import { designPrototype, designWorkbench, project } from "@repo/contracts";
import { operations as stageOperations, StageDraft, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtRoundDigest, aidtRoundPayload, aidtRoundConfirmation } from "@repo/contracts/aidt-workshop/aidt-round-completion";
import { confirmAidtVerificationQuestion } from "../features/aidt/lib/aidt-verification-loop";
import { updateAidtPrototypeReference } from "../features/aidt/lib/aidt-prototype-reference";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { bearerOf } from "./chat-v2-send";

const requireApi = createRequire(resolve(__dirname, "../../api/package.json"));

export async function confirmBrowserGuideFields(page: Page, answers: readonly (readonly [string, string])[]) {
  const guide = page.getByTestId("aidt-field-guide");
  for (const [label, answer] of answers) {
    const field = guide.getByRole("textbox", { name: label, exact: true });
    await field.fill(answer);
    await guide.getByRole("button", { name: "提交本项", exact: true }).click();
    const proposal = guide.getByTestId("aidt-guide-proposal");
    await expect(proposal).toHaveText(answer);
    await guide.getByRole("button", { name: "确认并继续", exact: true }).click();
    await expect(proposal).toHaveCount(0);
  }
}

async function isolatedDatabaseConfig(kind: "appConfig" | "migrationConfig") {
  const db = process.env.WORKSPACEX_DB;
  if (!process.env.WORKSPACEX_ISOLATION_ID || !db?.startsWith("wsx_") || process.env.PGDATABASE !== db ||
      !["127.0.0.1", "localhost"].includes(process.env.PGHOST ?? "") || process.env.WORKSPACEX_DEPLOY_PROFILE) {
    throw new Error("AIDT historical fixtures require an owned loopback PostgreSQL test database.");
  }
  const { tsImport } = requireApi("tsx/esm/api");
  const pgConfig = await tsImport(pathToFileURL(resolve(__dirname, "../../api/src/infrastructure/db/pg-config.ts")).href, pathToFileURL(__filename).href);
  const config = pgConfig[kind]();
  expect(config.database).toBe(db);
  expect(config.host).toBe(process.env.PGHOST);
  return config;
}

/** Reconstruct a pre-guide fixture at the migration boundary. Fresh work is
 * always exercised from an actual guide and the normal application API. */
export async function seedLegacyStage(page: Page, projectId: string, stageId: number,
  draft: SharedStageValue["content"]["draft"], sourceStageRevisions: SharedStageValue["sourceStageRevisions"]) {
  const digest = await aidtRoundDigest(aidtRoundPayload(projectId, stageId, draft, sourceStageRevisions));
  const content = { schemaVersion: 1, draft: { ...draft, fields: { ...draft.fields,
    roundCompletion: aidtRoundConfirmation(projectId, stageId, digest, stageId === 4 || stageId === 5) } } };
  const { Client } = requireApi("pg");
  const client = new Client(await isolatedDatabaseConfig("migrationConfig"));
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.current_org',$1,true)", [FULLSTACK_E2E.orgId]);
    await client.query(`INSERT INTO aidt_stage_revisions(org_id,project_id,stage_id,revision,content,source_stage_revisions,updated_by,operation_id,request_key)
      VALUES($1,$2,$3,1,$4::jsonb,$5::jsonb,$6,$7,'historical-browser-fixture')`,
      [FULLSTACK_E2E.orgId, projectId, stageId, JSON.stringify(content), JSON.stringify(sourceStageRevisions), FULLSTACK_E2E.leadUserId, randomUUID()]);
    await client.query("INSERT INTO aidt_guide_legacy_heads(org_id,project_id,stage_id,revision) VALUES($1,$2,$3,1)", [FULLSTACK_E2E.orgId, projectId, stageId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
  const { stage } = stageOperations.get.out.parse(await aidtFixtureApi(page, `/projects/${projectId}/aidt/stages/${stageId}`));
  expect(stage?.sourceStageRevisions).toEqual(sourceStageRevisions);
  return stage!;
}

/** Isolated compatibility snapshots are prerequisite data only. The subject of each
 * guide test is proposed and confirmed through the rendered controls. */
export async function seedPriorWorkshopStages(page: Page, projectId: string, count: number) {
  const rows: Record<string, string>[] = [
    { rewrittenTheme: "合成夹具：如何减少午休时排队等候？" }, { interviewObject: "合成夹具：赶课的学生" },
    { hmw: "合成夹具：如何让学生比较等候时间？" }, { chosenIdea: "合成夹具：显示可领取时段" },
    { prototypeDesign: "合成夹具：食堂静态看板" }, { reflection: "合成夹具：下一轮需现场复测" },
  ];
  let prior: SharedStageValue | null = null;
  for (let index = 0; index < count; index++) {
    const stageId = index + 1;
    const sourceStageRevisions: { stageId: number; revision: number }[] = prior ? [{ stageId: prior.stageId, revision: prior.revision }] : [];
    const draft = { fields: { ...rows[index] }, ideas: [], selectedIdeaId: "" };
    prior = await seedLegacyStage(page, projectId, stageId, draft, sourceStageRevisions);
  }
  return prior;
}

export async function aidtFixtureApi<T = unknown>(page: Page, path: string, method = "GET", body?: unknown) {
  const response = await page.request.fetch(`/__fullstack_api${path}`, {
    method, headers: { authorization: `Bearer ${await bearerOf(page)}` },
    ...(body === undefined ? {} : { data: body }),
  });
  expect(response.ok(), `${method} ${path}: ${response.status()}`).toBe(true);
  return response.json() as Promise<T>;
}

export async function seedLegacyDesignVersion(page: Page, projectId: string) {
  const config = await isolatedDatabaseConfig("appConfig");
  const design = designWorkbench.operations.createProject.out.parse(await aidtFixtureApi(page, "/pm-designs", "POST", {
    name: "测试夹具 · 口味对比卡", template: "ui",
  })).project;
  const linked = await aidtFixtureApi(page, `/projects/${projectId}/resources`, "POST", { projectId, kind: "design", resourceId: design.id });
  project.operations.linkProjectResource.out.parse(linked);
  // Seed deterministic artwork through the same scoped repository that appends native Design snapshots.
  // Browser and HTTP assertions below use the real services. The test does not claim model generation.
  const { PgDatabase } = requireApi("./src/infrastructure/db/pg-database.ts");
  const { PgDesignProjectRepository } = requireApi("./src/infrastructure/design-workbench/pg-design-project-repository.ts");
  const db = new PgDatabase(config);
  const repository = new PgDesignProjectRepository(db).forOrg(FULLSTACK_E2E.orgId);
  const versions = [];
  try {
    for (const value of ["首版口味标签", "新版口味标签"]) {
      const written = await repository.update(design.id, FULLSTACK_E2E.leadUserId, {
        frames: ["菜单"], prototype: [designPrototype.PrototypeNode.parse({ id: "menu-title", type: "text", props: { content: value } })],
      }, { source: "user", summary: value });
      expect(written).toBeTruthy();
      const receipt = repository.lastRecordedVersion();
      expect(receipt).toBeTruthy();
      versions.push(receipt.id as string);
    }
  } finally { await db.close(); }
  const versionPath = `/pm-designs/${design.id}/versions/${versions[0]}`;
  const { version } = await aidtFixtureApi<{ version: { id: string; seq: number; summary: string; createdAt: string; source: "user"; prototype: unknown[] } }>(page, versionPath);
  expect(version).toMatchObject({ id: versions[0], seq: 1, summary: "首版口味标签", prototype: [expect.objectContaining({ props: expect.objectContaining({ content: "首版口味标签" }) })] });
  // Legacy aggregate isolation input only. No selected ideas, confirmed text,
  // modern prototype entity or handoff is fabricated by this deterministic seed.
  const question = confirmAidtVerificationQuestion(updateAidtPrototypeReference({
    fields: { verificationQuestion: "能否区分两种奶感？", beforeTestBelief: "并排看更清楚。" }, ideas: [], selectedIdeaId: "",
  }, { designId: design.id, designName: design.name, versionId: version.id, seq: version.seq, summary: version.summary, createdAt: version.createdAt, source: version.source, frameCount: 1, generatedFrameCount: 1 }));
  if (!question) throw new Error("Expected a valid saved verification question.");
  const previous = await seedPriorWorkshopStages(page, projectId, 4);
  const sourceStageRevisions = [{ stageId: 4, revision: previous!.revision }];
  const stage5 = await seedLegacyStage(page, projectId, 5, StageDraft.parse(question), sourceStageRevisions);
  return { designId: design.id, versionId: version.id, revision: stage5.revision, stage: stage5 };
}

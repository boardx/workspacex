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
import { AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { bearerOf, sendViaWorkbench, type PersistedMessage } from "./chat-v2-send";

const requireApi = createRequire(resolve(__dirname, "../../api/package.json"));

/** The scoped guide ledger and assistant turn are independent durable projections. */
export function guideBrowserScope(page: Page) {
  const url = new URL(page.url());
  const projectId = url.pathname.split("/").at(-1)!;
  const summary = url.searchParams.has("summary") || url.searchParams.has("summaryThread");
  const stageId = summary ? 7 : Number(url.searchParams.get("step"));
  const entityId = url.searchParams.get("entity") || (summary ? "group-report" : "");
  const threadId = url.searchParams.get(summary ? "summaryThread" : "thread");
  const guidePath = "/projects/" + projectId + "/aidt/stages/" + stageId + "/guide" + (entityId ? "?" + new URLSearchParams({entityId}) : "");
  return { projectId, stageId, entityId, threadId, guidePath };
}
export async function sendAidtChatMessage(page: Page, message: string) {
  await expect.poll(() => guideBrowserScope(page).threadId).toMatch(/^thr_aidt_/);
  const { threadId } = guideBrowserScope(page);
  const history = async () => (await aidtFixtureApi<{messages:PersistedMessage[]}>(page, "/chat/threads/" + threadId + "/messages?limit=100")).messages;
  const known = new Set((await history()).map(item => item.id));
  await sendViaWorkbench(page, message);
  let assistant: PersistedMessage | undefined;
  await expect.poll(async () => {
    const fresh = (await history()).filter(item => !known.has(item.id));
    assistant = fresh.find(item => item.authorKind === "agent" && !!item.agentRunId);
    return fresh.some(item => item.authorKind === "human" && item.text === message) && !!assistant;
  }, { timeout:60_000, message:"The native thread must persist the human and assistant turns." }).toBe(true);
  return assistant!;
}

export async function sendGuideMessage(page: Page, message: string) {
  const { guidePath } = guideBrowserScope(page);
  const read = async () => AidtGuideState.parse(await aidtFixtureApi(page, guidePath));
  const before = await read();
  const assistant = await sendAidtChatMessage(page, message);
  await expect.poll(async () => (await read()).revision, { timeout:15_000, message:"The native tool must advance the shared guide." }).toBeGreaterThan(before.revision);
  return {state:await read(), assistant};
}

export async function confirmBrowserGuideFields(page: Page, answers: readonly (readonly [string, string])[]) {
  for (const [, answer] of answers) await sendGuideMessage(page, answer);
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
  draft: SharedStageValue["content"]["draft"], sourceStageRevisions: SharedStageValue["sourceStageRevisions"],
  actor = { orgId: String(FULLSTACK_E2E.orgId), userId: String(FULLSTACK_E2E.leadUserId) }) {
  const digest = await aidtRoundDigest(aidtRoundPayload(projectId, stageId, draft, sourceStageRevisions));
  const content = { schemaVersion: 1, draft: { ...draft, fields: { ...draft.fields,
    roundCompletion: draft.fields.roundCompletion ?? aidtRoundConfirmation(projectId, stageId, digest, stageId === 4 || stageId === 5) } } };
  const { Client } = requireApi("pg");
  const client = new Client(await isolatedDatabaseConfig("migrationConfig"));
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.current_org',$1,true)", [actor.orgId]);
    await client.query(`INSERT INTO aidt_stage_revisions(org_id,project_id,stage_id,revision,content,source_stage_revisions,updated_by,operation_id,request_key)
      VALUES($1,$2,$3,1,$4::jsonb,$5::jsonb,$6,$7,'historical-browser-fixture')`,
      [actor.orgId, projectId, stageId, JSON.stringify(content), JSON.stringify(sourceStageRevisions), actor.userId, randomUUID()]);
    await client.query("INSERT INTO aidt_guide_legacy_heads(org_id,project_id,stage_id,revision) VALUES($1,$2,$3,1)", [actor.orgId, projectId, stageId]);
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
export async function seedPriorWorkshopStages(page: Page, projectId: string, count: number, actor?: { orgId: string; userId: string }) {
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
    prior = await seedLegacyStage(page, projectId, stageId, draft, sourceStageRevisions, actor);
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

export async function createAidtFixtureProject(page: Page, name: string) {
  const created = await aidtFixtureApi(page, project.operations.createProject.path, "POST", {
    name: name + " " + randomUUID().slice(0, 8), orgId: FULLSTACK_E2E.orgId, kind: "general", blueprintVersionId: null,
  });
  const { id } = project.operations.createProject.out.omit({ provenanceEventId: true }).parse(created);
  await aidtFixtureApi(page, `/projects/${id}/tags`, "PATCH", { projectId: id, tags: ["workspacex:aidt"] });
  return id;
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

/** Match the assistant's public message to the immutable native run and the same guide transaction. */
export async function assertNativeGuideReceipt(page: Page, runId: string, defaultAgentId: string, materialRevision?: number) {
  const scope = guideBrowserScope(page);
  const {Client} = requireApi("pg");
  const db = new Client(await isolatedDatabaseConfig("appConfig"));
  await db.connect();
  try {
    await db.query("BEGIN READ ONLY");
    await db.query("SELECT set_config('app.current_org',$1,true)", [FULLSTACK_E2E.orgId]);
    const {rows} = await db.query(`SELECT r.agent_id, r.runtime_profile, m.body, g.record->'nativeTurn'->>'chatMessageId'=r.input_message_id AS same_message,
      EXISTS (SELECT 1 FROM agent_run_steps s WHERE s.org_id=r.org_id AND s.run_id=r.id AND s.tool_name='wx_aidt_transition') AS called_tool
      FROM agent_runs r JOIN chat_messages m ON m.org_id=r.org_id AND m.thread_id=r.thread_id AND m.id=r.input_message_id
      JOIN aidt_guide_revisions g ON g.org_id=r.org_id AND g.project_id=$3 AND g.stage_id=$4 AND g.entity_id=$5
      AND g.record->'nativeTurn'->>'runId'=r.id
      WHERE r.org_id=$1 AND r.id=$2 AND r.thread_id=$6`,
    [FULLSTACK_E2E.orgId,runId,scope.projectId,scope.stageId,scope.entityId,scope.threadId]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({agent_id:defaultAgentId, runtime_profile:"native-v1",same_message:true,called_tool:true});
    if (materialRevision !== undefined) {
      const saved = await db.query(`SELECT r.status,r.ended_at <= s.updated_at AS saved_after_run FROM agent_runs r
        JOIN aidt_stage_revisions s ON s.org_id=r.org_id AND s.project_id=$3 AND s.stage_id=$4 AND s.revision=$5
        WHERE r.org_id=$1 AND r.id=$2`, [FULLSTACK_E2E.orgId,runId,scope.projectId,scope.stageId,materialRevision]);
      expect(saved.rows).toEqual([{status:"succeeded",saved_after_run:true}]);
    }
    await db.query("COMMIT");
    return rows[0].body as string;
  } finally { await db.end(); }
}

import { readInterviewMarkdown } from "../../src/application/interview/read-interview-markdown";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { createDigitalInterviewDraft } from "../../src/application/interview/create-digital-interview-draft";
import { PgDigitalInterviewRepository } from "../../src/infrastructure/interview/pg-digital-interview-repository";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appendInterviewMarkdownDocument } from "../../src/infrastructure/interview/interview-markdown-store";
import { PgInterviewMarkdownReader } from "../../src/infrastructure/interview/pg-interview-markdown-reader";
import { PgInterviewScopeRepository } from "../../src/infrastructure/interview/pg-interview-scope-repository";
import { UuidDecisionIdFactory } from "../../src/infrastructure/identity/in-memory-session-store";
import { generateInterviewMarkdown, generateValidOutline, normalizeGeneratedOutline } from "../../src/application/interview/generate-interview-markdown";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { toOrgId } from "../../src/domain/org-id";
import { addOrgMember, asOwner, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";

process.env.KERNEL_ALLOW_TEST_PRINCIPAL = "1";
process.env.KERNEL_QUIET = "1";

const teacherAnalysis = [
  "## 研究目标\n研究教师最近一次备课中如何选择资料，支持教学工具的范围决策。",
  "## 访谈对象与专家类型\n分别访谈不同教龄教师与教研负责人，核对个人实践与组织规范。",
  "## 研究范围\n聚焦最近一周的真实备课流程，不推断课堂成绩或工具的长期效果。",
  "## 成功标准\n收集完整备课案例、未使用工具的反例及可核对教案，支持下一步决策。",
  "## 研究建议\n1. 请教师还原最近一次备课时间线，并展示教案，以核对实际任务而非理想流程。\n2. 对比使用和未使用辅助工具的备课案例，追问选择理由，验证时间成本的差异。\n3. 访谈教研负责人核对审阅规则，寻找工具没有帮助的反例，避免预设工具有效。",
  "## 待验证假设\n辅助工具是否节约教师备课时间，仍需要相同任务的案例与反例交叉验证。",
  "## 适用边界\n当前只有研究需求，未收集真人访谈或客观成绩，不能宣称教学效果提升。",
].join("\n\n");

const ORG = "org-digital-interview-f02";
const OTHER_ORG = "org-digital-interview-f02-other";
const USER = "u-digital-interview-f02";
const EXPERT_VERSION = "agent-version-f02";
let app: NestExpressApplication;
let base = "";
let db: PgDatabase;

const auth = { "x-kernel-test-principal": `${USER}:${ORG}` };

it("normalizes generated outlines to expert headings and direct numbered questions", () => {
  const experts = "## [护士长](#expert-nurse)\n\n### 专业角色\n护士长\n\n## [产品经理](#expert-pm)\n";
  const generated = "## [护士长](#expert-nurse)\n\n### 背景\n1. 用于了解交接背景\n2. 你是谁？\n4. 请描述最近一次交接？\n\n## [产品经理](#expert-pm)\n\n1. 为什么调整流程？\n\n目的：验证假设。";
  expect(normalizeGeneratedOutline(generated, experts)).toBe("## [护士长](#expert-nurse)\n\n1. 你是谁？\n2. 请描述最近一次交接？\n\n## [产品经理](#expert-pm)\n\n1. 为什么调整流程？");
  expect(normalizeGeneratedOutline("## [护士长](#expert-nurse)\n\n1. 你是谁？", experts)).toBeNull();
});

it("retries one structurally invalid outline with explicit missing expert requirements", async () => {
  const experts = "## [护士长](#expert-nurse)\n\n## [产品经理](#expert-pm)\n";
  const prompts: string[] = [];
  const outputs = [
    "## [护士长](#expert-nurse)\n\n1. 最近一次交接发生了什么？",
    "## [护士长](#expert-nurse)\n\n1. 最近一次交接发生了什么？\n\n## [产品经理](#expert-pm)\n\n1. 最近一次调整流程发生了什么？",
  ];
  const result = await generateValidOutline({ complete: async ({ user }: { user: string }) => {
    prompts.push(user);
    return { text: outputs[prompts.length - 1]! };
  } }, { modelProvider: "test", modelId: "test", system: "system", user: "context", expertsMarkdown: experts });
  expect(result).toContain("#expert-pm");
  expect(prompts).toHaveLength(2);
  expect(prompts[1]).toContain("产品经理");
  expect(prompts[1]).toContain("前一次输出未通过结构校验");
});

it("authorizes interview before multipart parsing and stores uploaded Markdown only as a draft",async()=>{
  const headers={...auth,"content-type":"multipart/form-data; boundary=broken-boundary"};
  const hidden=await fetch(`${base}/interviews/digital/itv-f02-same-org-hidden/markdown/attachments?expectedVersion=1&expectedDocumentVersion=0`,{method:"POST",headers,body:"malformed multipart without file"});
  expect(hidden.status).toBe(404);
  await db.withTenant(toOrgId(ORG),s=>s.query(`INSERT INTO digital_interview_revisions(org_id,id,interview_id,revision_number,created_by) VALUES($1,'revision-api-upload-4483','itv-f02-visible',1,$2)`,[ORG,USER]));
  const form=new FormData();form.append("file",new Blob(["# 上传需求\r\n中文 🧪"],{type:"text/markdown"}),"需求.md");
  const uploaded=await fetch(`${base}/interviews/digital/itv-f02-visible/markdown/attachments?expectedVersion=1&expectedDocumentVersion=0`,{method:"POST",headers:auth,body:form});
  expect(uploaded.status).toBe(201);
  const result=await uploaded.json();expect(result.original.filename).toBe("需求.md");expect(result.source.documents[0].markdown).toContain("# 上传需求\r\n中文 🧪");
  expect(result.source.states[0].status).toBe("draft");expect(result.source.version).toBe(2);
});

it("source revision endpoint copies confirmed bytes as an editable branch and rejects stale or denied requests",async()=>{
  await db.withTenant(toOrgId(ORG),async session=>{
    await session.query(`INSERT INTO digital_interview_revisions(org_id,id,interview_id,revision_number,created_by) VALUES($1,'revision-api-branch-4483','itv-f02-visible',1,$2)`,[ORG,USER]);
    await appendInterviewMarkdownDocument(session,{orgId:toOrgId(ORG),interviewId:"itv-f02-visible",revisionId:"revision-api-branch-4483",step:"intake",title:"需求",markdown:"# 原文\r\n中文 🧪",evidenceMode:"simulated",references:[],expectedVersion:0});
  });
  const headers={...auth,"content-type":"application/json"};
  const request=(id:string,expectedVersion:number)=>fetch(`${base}/interviews/digital/${id}/markdown/revision`,{method:"POST",headers,body:JSON.stringify({expectedVersion,fromStep:"intake"})});
  expect((await request("itv-f02-same-org-hidden",1)).status).toBe(404);
  expect((await request("itv-f02-visible",2)).status).toBe(409);
  const response=await request("itv-f02-visible",1);expect(response.status).toBe(201);
  const source=await response.json();expect(source.execution).toBeNull();expect(source.version).toBe(2);
  expect(source.revisionId).not.toBe("revision-api-branch-4483");expect(source.documents[0].markdown).toBe("# 原文\r\n中文 🧪");
  expect(source.states[0].status).toBe("draft");
});

it("initialization is an explicit authorized POST and ordinary GET remains read-only", async () => {
  const path = `${base}/interviews/digital/itv-f02-visible/markdown`;
  const before = await (await fetch(path, { headers: auth })).json();
  expect(before.documents).toEqual([]);
  expect(before.version).toBe(1);
  const headers = { ...auth, "content-type": "application/json" };
  const response = await fetch(`${path}/initialize`, { method: "POST", headers, body: JSON.stringify({ expectedVersion: 1 }) });
  expect(response.status).toBe(201);
  const result = await response.json();
  expect(result.revisionId).toBeTruthy();
  expect(result.version).toBe(2);
  const second = await fetch(`${path}/initialize`, { method: "POST", headers, body: JSON.stringify({ expectedVersion: 2 }) });
  expect((await second.json()).version).toBe(2);
  for (const id of ["itv-f02-same-org-hidden", "itv-f02-hidden", "missing-initialize"]) {
    expect((await fetch(`${base}/interviews/digital/${id}/markdown/initialize`, { method: "POST", headers, body: JSON.stringify({ expectedVersion: 1 }) })).status).toBe(404);
  }
});

it("confirmation appends an immutable source version and keeps raw Markdown unchanged", async () => {
  await db.withTenant(toOrgId(ORG), (session) => session.query(`INSERT INTO digital_interview_revisions(org_id,id,interview_id,revision_number,created_by) VALUES($1,'revision-api-confirm-4400','itv-f02-visible',1,$2)`, [ORG, USER]));
  const markdown = "# 需求\r\n\r\n教师上次备课 🧪\r\n";
  const headers = { ...auth, "content-type": "application/json" };
  const saved = await (await fetch(`${base}/interviews/digital/itv-f02-visible/markdown/intake`, { method: "POST", headers, body: JSON.stringify({ markdown, expectedVersion: 1, expectedDocumentVersion: 0 }) })).json();
  const draft = saved.documents[0];
  const confirm = await fetch(`${base}/interviews/digital/itv-f02-visible/markdown/intake/confirm`, { method: "POST", headers, body: JSON.stringify({ expectedVersion: saved.version, expectedDocumentVersion: draft.version }) });
  expect(confirm.status).toBe(201);
  const result = await confirm.json();
  expect(result.documents[0].markdown).toBe(markdown);
  expect(result.documents[0].version).toBe(2);
  expect(result.states[0]).toMatchObject({ status: "confirmed", failure: null });
  expect(result.version).toBe(3);
  const editing = await fetch(`${base}/interviews/digital/itv-f02-visible/markdown/intake`, { method: "POST", headers, body: JSON.stringify({ markdown: "# 静默覆盖", expectedVersion: result.version, expectedDocumentVersion: 2 }) });
  expect(editing.status).toBe(409);
  const original = await db.withTenant(toOrgId(ORG), (session) => session.query<{ markdown: string; status: string }>("SELECT markdown,status FROM digital_interview_artifact_versions WHERE org_id=$1 AND artifact_id=$2", [ORG, draft.documentId]));
  expect(original.rows[0]).toEqual({ markdown, status: "draft" });
});

it("partialFailurePreservesMarkdown and retry appends a new document version", async () => {
  await db.withTenant(toOrgId(ORG), async (session) => {
    await session.query(`INSERT INTO digital_interview_revisions(org_id,id,interview_id,revision_number,created_by) VALUES($1,'revision-api-partial-4400','itv-f02-visible',1,$2)`, [ORG, USER]);
    await appendInterviewMarkdownDocument(session, { orgId: toOrgId(ORG), interviewId: "itv-f02-visible", revisionId: "revision-api-partial-4400", step: "intake", title: "需求", markdown: "# 需求\n教师备课", evidenceMode: "simulated", references: [], expectedVersion: 0 });
  });
  let calls = 0;
  const partial = "# 研究分析\r\n\r\n## 已生成目标\r\n理解备课行为。\r\n";
  const continuation = `效率是否提升需验证。\r\n\r\n${teacherAnalysis.replace(/\n/gu, "\r\n")}`;
  const deps = { repo: new PgDigitalInterviewRepository(db), scope: new PgInterviewScopeRepository(db), decisions: new UuidDecisionIdFactory(), reader: new PgInterviewMarkdownReader(db), modelProvider: "test", modelId: "test", model: { complete: async (request: { user: string; system: string }) => {
    calls += 1;
    if (calls >= 2) {
      expect(request.user).toContain(partial);
      expect(request.user).toContain("未确认");
      expect(request.system).toContain("续写");
    }
    return calls === 1 ? { text: partial, truncated: true }
      : calls === 2 ? { text: "\r\n## 待验证假设\r\n", truncated: true }
      : { text: continuation };
  } } };
  const input = { orgId: toOrgId(ORG), viewerUserId: USER, interviewId: "itv-f02-visible", step: "analysis" as const, expectedVersion: 1, expectedDocumentVersion: 0 };
  await expect(generateInterviewMarkdown(deps, input)).rejects.toThrow("AI_GENERATION_UNAVAILABLE");
  const restored = await (await fetch(`${base}/interviews/digital/itv-f02-visible/markdown`, { headers: auth })).json();
  const document = restored.documents.find((doc: { step: string }) => doc.step === "analysis");
  expect(document?.markdown).toBe(partial);
  expect(restored.states.find((state: { documentId: string }) => state.documentId === document.documentId)).toMatchObject({ status: "failed", failure: { code: "AI_GENERATION_UNAVAILABLE", retryable: true } });
  await expect(generateInterviewMarkdown(deps, { ...input, expectedVersion: restored.version, expectedDocumentVersion: document.version })).rejects.toThrow("AI_GENERATION_UNAVAILABLE");
  const second = await (await fetch(`${base}/interviews/digital/itv-f02-visible/markdown`, { headers: auth })).json();
  const secondDocument = second.documents.find((doc: { step: string }) => doc.step === "analysis");
  expect(secondDocument.markdown).toBe(`${partial}\r\n## 待验证假设\r\n`);
  const retried = await generateInterviewMarkdown(deps, { ...input, expectedVersion: second.version, expectedDocumentVersion: secondDocument.version });
  expect(retried.documents.find((doc) => doc.step === "analysis")?.version).toBe(3);
  expect(retried.documents.find((doc) => doc.step === "analysis")?.markdown).toBe(`${partial}\r\n## 待验证假设\r\n${continuation}`);
  expect(calls).toBe(3);
  const archived = await db.withTenant(toOrgId(ORG), (session) => session.query<{ markdown: string }>("SELECT markdown FROM digital_interview_artifact_versions WHERE org_id=$1 AND artifact_id=$2", [ORG, document.documentId]));
  expect(archived.rows[0]?.markdown).toBe(partial);
});

it.each(["confirmed", "completed"] as const)("rejects %s generation targets before invoking the model", async (status) => {
  await db.withTenant(toOrgId(ORG), async (session) => {
    await session.query(`INSERT INTO digital_interview_revisions(org_id,id,interview_id,revision_number,created_by) VALUES($1,'revision-api-immutable-4476','itv-f02-visible',1,$2)`, [ORG, USER]);
    for (const step of ["intake", "analysis"] as const) {
      await appendInterviewMarkdownDocument(session, { orgId: toOrgId(ORG), interviewId: "itv-f02-visible", revisionId: "revision-api-immutable-4476", step, title: step, markdown: `# ${step}`, evidenceMode: "simulated", references: [], expectedVersion: 0, status: step === "analysis" ? status : "confirmed" });
    }
  });
  let calls = 0;
  const reader = new PgInterviewMarkdownReader(db);
  const before = (await reader.readCurrent(toOrgId(ORG), "itv-f02-visible"))!;
  const deps = { repo: new PgDigitalInterviewRepository(db), scope: new PgInterviewScopeRepository(db), decisions: new UuidDecisionIdFactory(), reader, modelProvider: "test", modelId: "test", model: { complete: async () => { calls++; return { text: "# 不应生成" }; } } };
  await expect(generateInterviewMarkdown(deps, { orgId: toOrgId(ORG), viewerUserId: USER, interviewId: "itv-f02-visible", step: "analysis", expectedVersion: before.version, expectedDocumentVersion: 1 })).rejects.toThrow("DIGITAL_INTERVIEW_STEP_INVALID");
  expect(calls).toBe(0);
  expect(await reader.readCurrent(toOrgId(ORG), "itv-f02-visible")).toEqual(before);
});

it("modelConsumesConfirmedMarkdown through the real source repository and saves raw generated analysis", async () => {
  const raw = "# 需求\r\n\r\n研究教师备课的最近一次真实行为 🧪\r\n";
  await db.withTenant(toOrgId(ORG), async (session) => {
    await session.query(`INSERT INTO digital_interview_revisions(org_id,id,interview_id,revision_number,created_by) VALUES($1,'revision-api-model-4400','itv-f02-visible',1,$2)`, [ORG, USER]);
    await appendInterviewMarkdownDocument(session, { orgId: toOrgId(ORG), interviewId: "itv-f02-visible", revisionId: "revision-api-model-4400", step: "intake", title: "原始需求", markdown: raw, evidenceMode: "simulated", references: [], expectedVersion: 0 });
  });
  const output = `[研究目标](#研究目标)\r\n\r\n# 研究分析\r\n\r\n${teacherAnalysis.replace(/\n/gu, "\r\n")}`;
  let calls = 0;
  const deps = {
    repo: new PgDigitalInterviewRepository(db), scope: new PgInterviewScopeRepository(db),
    decisions: new UuidDecisionIdFactory(), reader: new PgInterviewMarkdownReader(db),
    modelProvider: "test", modelId: "markdown-analysis-test",
    model: { complete: async (input: { user: string; system: string }) => {
      calls += 1;
      expect(input.user).toContain(raw);
      expect(input.user).not.toContain("\\r\\n");
      expect(input.system).toContain("Markdown");
      return { text: output, usage: { inputTokens: 10, outputTokens: 20 } };
    } },
  };
  const input = { orgId: toOrgId(ORG), viewerUserId: USER, interviewId: "itv-f02-visible", step: "analysis" as const, expectedVersion: 1, expectedDocumentVersion: 0 };
  await expect(generateInterviewMarkdown(deps, { ...input, expectedDocumentVersion: 99 })).rejects.toThrow("CONCURRENT_MODIFICATION");
  expect(calls).toBe(0);
  const generated = await generateInterviewMarkdown(deps, input);
  expect(generated.documents.find((doc) => doc.step === "analysis")?.markdown).toBe(output);
  expect(generated.version).toBe(2);
  await expect(generateInterviewMarkdown(deps, input)).rejects.toThrow("CONCURRENT_MODIFICATION");
  await expect(generateInterviewMarkdown(deps, { ...input, interviewId: "itv-f02-same-org-hidden" })).rejects.toThrow();
  expect(calls).toBe(1);
});

it("staleVersionCannotOverwrite Markdown and draft text cannot promote evidence", async () => {
  await db.withTenant(toOrgId(ORG), (session) => session.query(
    `INSERT INTO digital_interview_revisions(org_id,id,interview_id,revision_number,created_by) VALUES($1,'revision-api-write-4400','itv-f02-visible',1,$2)`, [ORG, USER],
  ));
  const url = `${base}/interviews/digital/itv-f02-visible/markdown/intake`;
  const save = (body: unknown) => fetch(url, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(body) });
  const markdown = "# 原始需求\r\n\r\n中文 🧪\r\n> 不可覆盖\r\n";
  const first = await save({ markdown, expectedVersion: 1, expectedDocumentVersion: 0 });
  expect(first.status).toBe(201);
  const saved = await first.json();
  expect(saved.documents[0].markdown).toBe(markdown);
  expect(saved.documents[0].evidenceMode).toBe("simulated");
  expect(saved.version).toBe(2);
  expect((await save({ markdown: "# 覆盖旧版本", expectedVersion: 1, expectedDocumentVersion: 0 })).status).toBe(409);
  expect((await save({ markdown: "# 宣称真人批准", expectedVersion: 2, expectedDocumentVersion: 1, evidenceMode: "participant", status: "completed" })).status).toBe(400);
  const current = await (await fetch(`${base}/interviews/digital/itv-f02-visible/markdown`, { headers: auth })).json();
  expect(current.documents[0].markdown).toBe(markdown);
  expect(current.documents[0].version).toBe(1);
  for (const id of ["itv-f02-same-org-hidden", "itv-f02-hidden", "missing-4400"]) {
    const denied = await fetch(`${base}/interviews/digital/${id}/markdown/intake`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ markdown, expectedVersion: 1, expectedDocumentVersion: 0 }) });
    expect(denied.status).toBe(404);
  }
});

it("apiPreservesMarkdownBytes in an authorized source document envelope", async () => {
  const markdown = "# 原文\r\n\r\n中文 🧪\r\n\r\n| 字段 | 值 |\r\n| --- | --- |\r\n| 特殊字符 | `a_b` |\r\n";
  await db.withTenant(toOrgId(ORG), async (session) => {
    await session.query(`INSERT INTO digital_interview_revisions(org_id,id,interview_id,revision_number,created_by) VALUES($1,'revision-api-md-4400','itv-f02-visible',1,$2)`, [ORG, USER]);
    await appendInterviewMarkdownDocument(session, { orgId: toOrgId(ORG), interviewId: "itv-f02-visible", revisionId: "revision-api-md-4400", step: "intake", title: "原文", markdown, evidenceMode: "simulated", references: [], expectedVersion: 0 });
  });
  const response = await fetch(`${base}/interviews/digital/itv-f02-visible/markdown`, { headers: auth });
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.documents[0].markdown).toBe(markdown);
  expect(result.documents[0].evidenceMode).toBe("simulated");
  expect(result.version).toBe(1);
  for (const id of ["itv-f02-same-org-hidden", "itv-f02-hidden", "missing-4400"]) {
    const denied = await fetch(`${base}/interviews/digital/${id}/markdown`, { headers: auth });
    expect(denied.status).toBe(404);
    expect(await denied.text()).not.toContain(markdown);
  }
});

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  db = new PgDatabase(appConfig());
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address();
  base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(ORG, OTHER_ORG);
  await db.close();
});

beforeEach(async () => {
  await resetOrgs(ORG, OTHER_ORG);
  const fixture = await seedOrg({ orgId: ORG, projectId: "proj-f02" });
  await addOrgMember(ORG, USER, "consultant", fixture.teams.energy!);
  await seedOrg({ orgId: OTHER_ORG, projectId: "proj-f02-other" });

  const repo = new PgDigitalInterviewRepository(db);
  await createDigitalInterviewDraft(
    { repo, ids: { next: () => "itv-f02-visible" } },
    {
      orgId: toOrgId(ORG), actorId: USER,
      scope: { kind: "none", projectId: null, researchProjectId: null },
      name: "德国采购决策链", tags: ["采购决策", "德国市场"], topic: "谁拥有采购否决权",
    },
  );
  await createDigitalInterviewDraft(
    { repo, ids: { next: () => "itv-f02-same-org-hidden" } },
    {
      orgId: toOrgId(ORG), actorId: "u-f02-other-member",
      scope: { kind: "none", projectId: null, researchProjectId: null },
      name: "同组织也不可泄露", tags: ["私密"], topic: "只有创建者可见",
    },
  );
  await createDigitalInterviewDraft(
    { repo, ids: { next: () => "itv-f02-hidden" } },
    {
      orgId: toOrgId(OTHER_ORG), actorId: "u-other",
      scope: { kind: "none", projectId: null, researchProjectId: null },
      name: "不应泄露的访谈", tags: ["机密"], topic: "机密主题",
    },
  );

  // Published platform definitions are immutable. Only the legacy audience and
  // listing belong to this test tenant and are removed by resetOrgs.
  await asOwner(async (session) => {
    await session.query(
      `INSERT INTO agents
        (id,org_id,stable_name,name,status,creator_id,created_at,updated_at,published_version_id,
         initials,role,visibility,source,publish_state,model_id,concurrency_limit,degrade_policy)
       VALUES ('agent-f02-de',NULL,'de-procurement','德国采购总监','enabled',$1,now(),now(),NULL,
               'DE','负责德国制造业能源采购与供应商谈判','全组织可用','self','运行中','model-f02',2,'跟随组织级')
       ON CONFLICT (id) DO NOTHING`,
      [USER],
    );
    await session.query(
      `INSERT INTO agent_versions
        (id,org_id,agent_id,semantic_label,instruction_digest,instructions,skill_version_ids,
         model_provider,model_id,tool_policy,creator_id,created_at,published_at)
       VALUES ($1,NULL,'agent-f02-de','v1',$2,'instructions',ARRAY[]::text[],
               'deep-agent','model-f02','[]'::jsonb,$3,now(),now())
       ON CONFLICT (id) DO NOTHING`,
      [EXPERT_VERSION, "a".repeat(64), USER],
    );
    await session.query(
      "UPDATE agents SET published_version_id=$1 WHERE org_id IS NULL AND id='agent-f02-de' AND published_version_id IS NULL",
      [EXPERT_VERSION],
    );
    await session.query(
      `INSERT INTO ai_catalog_legacy_access(org_id,kind,entity_id,version_id)
       VALUES ($1,'agent','agent-f02-de',NULL),($1,'agent','agent-f02-de',$2)`,
      [ORG, EXPERT_VERSION],
    );
  });
  await db.withTenant(toOrgId(ORG), async (session) => {
    await session.query(
      `INSERT INTO capability_listings
        (id,org_id,kind,name,scope,owner_team_id,enabled,endpoint,abbr,duty,role_label)
       VALUES ('agent-f02-de',$1,'agent','德国采购总监','org-wide',NULL,true,NULL,'DE','负责德国制造业能源采购与供应商谈判','采购总监')`,
      [ORG],
    );
  });
});

describe("F02 数字访谈首屏 HTTP", () => {
  it("counts only completed selected experts in the current revision", async () => {
    await db.withTenant(toOrgId(ORG), async (session) => {
      await session.query(`UPDATE interview_sessions SET selected_expert_ids=ARRAY['a','b','c'], digital_status='report_pending'
        WHERE org_id=$1 AND id='itv-f02-visible'`, [ORG]);
      await session.query(`INSERT INTO digital_interview_revisions
        (org_id,id,interview_id,revision_number,is_current,created_by,superseded_at)
        VALUES ($1,'old','itv-f02-visible',1,false,$2,now()),($1,'current','itv-f02-visible',2,true,$2,NULL)`, [ORG,USER]);
      await session.query(`INSERT INTO digital_interview_expert_runs
        (org_id,interview_id,revision_id,expert_id,display_name,ordinal,status,total_questions,answers)
        VALUES ($1,'itv-f02-visible','old','b','Old',1,'completed',1,'[]'),
               ($1,'itv-f02-visible','current','a','A',1,'completed',1,'[]'),
               ($1,'itv-f02-visible','current','b','B',2,'failed',1,'[]'),
               ($1,'itv-f02-visible','current','c','C',3,'running',1,'[]'),
               ($1,'itv-f02-visible','current','removed','Removed',4,'completed',1,'[]')`, [ORG]);
    });
    const result = await fetch(`${base}/interviews/digital`, { headers: auth });
    expect(result.status).toBe(200);
    const body = await result.json();
    expect(body.items.find((item: { interviewId: string }) => item.interviewId === "itv-f02-visible"))
      .toMatchObject({ expertCount: 3, completedExpertCount: 1 });
  });

  it("历史列表只返回当前用户可见的数字访谈，并携带八态派生操作", async () => {
    const response = await fetch(`${base}/interviews/digital?status=draft`, { headers: auth });
    expect(response.status).toBe(200);
    const raw = await response.text();
    expect(raw).toContain("itv-f02-visible");
    expect(raw).not.toContain("itv-f02-hidden");
    expect(raw).not.toContain("不应泄露的访谈");
    expect(raw).not.toContain("itv-f02-same-org-hidden");
    expect(raw).not.toContain("同组织也不可泄露");
    expect(JSON.parse(raw)).toMatchObject({
      items: [{ interviewId: "itv-f02-visible", status: "draft", primaryAction: "confirm_topic" }],
    });
  });

  it("已发布 Agent 会获得明确的未分类 profile，不会在升级后从专家目录消失", async () => {
    const response = await fetch(`${base}/interviews/digital/experts`, { headers: auth });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      items: [{
        expertId: "agent-f02-de", agentDefinitionId: "agent-f02-de", agentVersion: EXPERT_VERSION,
        initials: "DE", displayName: "德国采购总监",
        role: "负责德国制造业能源采购与供应商谈判",
        domains: ["未分类"],
        category: "未分类", bio: "负责德国制造业能源采购与供应商谈判", location: "未指定", typicalAdvice: "暂无典型建议",
        age: 0, occupation: "负责德国制造业能源采购与供应商谈判", goals: [], interests: [],
        painPoints: [], motivations: [], influences: [],
        personalityTraits: { introvertExtrovert: 5, analyticalCreative: 5, busyTimeRich: 5 },
        serviceValue: "暂无服务价值说明",
        materialContextPackId: null, materialVersion: null,
        materialBoundary: "未绑定 Context Pack 材料版本", exploratory: true,
      }],
    });
  });

  it("已发布 Agent 版本不冒充材料版本，领域筛选也不读取角色文案", async () => {
    await db.withTenant(toOrgId(ORG), async (session) => {
      await session.query(
        `UPDATE digital_expert_profiles
            SET domains=ARRAY['采购与供应链','德国市场']
          WHERE org_id=$1 AND agent_id='agent-f02-de'`,
        [ORG],
      );
    });

    const byDomain = await fetch(`${base}/interviews/digital/experts?domain=采购与供应链`, { headers: auth });
    expect(byDomain.status).toBe(200);
    expect(await byDomain.json()).toMatchObject({
      items: [{
        expertId: "agent-f02-de",
        role: "负责德国制造业能源采购与供应商谈判",
        domains: ["采购与供应链", "德国市场"],
        category: "采购与供应链",
        materialBoundary: "未绑定 Context Pack 材料版本",
        exploratory: true,
      }],
    });

    const byRole = await fetch(
      `${base}/interviews/digital/experts?domain=${encodeURIComponent("负责德国制造业能源采购与供应商谈判")}`,
      { headers: auth },
    );
    expect(await byRole.json()).toEqual({ items: [] });
  });

  it("未认证请求明确返回 401，而不是成功空列表", async () => {
    const response = await fetch(`${base}/interviews/digital`);
    expect(response.status).toBe(401);
  });
});


describe("Studio history management (#3345)", () => {
  const itemPath = "/interviews/digital/itv-f02-visible";
  const jsonHeaders = { ...auth, "content-type": "application/json" };

  it("persists trimmed metadata and empty tags without invalidating workflow versions", async () => {
    const result = await fetch(`${base}${itemPath}/metadata`, {
      method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ name: "  新名称  ", tags: [] }),
    });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ interviewId: "itv-f02-visible", name: "新名称", tags: [] });
    const rows = await new PgDigitalInterviewRepository(db).listVisible({ orgId: toOrgId(ORG), viewerUserId: USER });
    expect(rows).toHaveLength(1);
    await db.withTenant(toOrgId(ORG), async (session) => {
      const saved = await session.query(`SELECT title,tags,version::integer AS version,digital_status FROM interview_sessions WHERE id=$1`, ["itv-f02-visible"]);
      expect(saved.rows[0]).toMatchObject({ title: "新名称", tags: [], version: 1, digital_status: "draft" });
    });
    const history = await fetch(`${base}/interviews/digital`, { headers: auth });
    expect(await history.json()).toMatchObject({ items: [{ name: "新名称", tags: [], canManage: true }] });
  });

  it("rejects invalid metadata and same-organization or cross-organization mutations", async () => {
    const invalid = await fetch(`${base}${itemPath}/metadata`, { method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ name: " ", tags: [] }) });
    expect(invalid.status).toBe(400);
    for (const id of ["itv-f02-same-org-hidden", "itv-f02-hidden", "itv-f02-missing"]) {
      const update = await fetch(`${base}/interviews/digital/${id}/metadata`, { method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ name: "unauthorized", tags: [] }) });
      expect(update.status).toBe(404);
      const remove = await fetch(`${base}/interviews/digital/${id}`, { method: "DELETE", headers: auth });
      expect(remove.status).toBe(404);
    }
    expect((await fetch(`${base}${itemPath}`, { method: "DELETE" })).status).toBe(401);
  });

  it("does not grant management rights to a visible collaborator", async () => {
    await db.withTenant(toOrgId(ORG), (session) => session.query(
      `INSERT INTO interview_collaborators(interview_id,user_id,org_id,added_by) VALUES($1,$2,$3,$4)`,
      ["itv-f02-same-org-hidden", USER, ORG, "u-f02-other-member"],
    ));
    const history = await (await fetch(`${base}/interviews/digital`, { headers: auth })).json();
    expect(history.items.find((item: { interviewId: string }) => item.interviewId === "itv-f02-same-org-hidden")).toMatchObject({ canManage: false });
    const path = `${base}/interviews/digital/itv-f02-same-org-hidden`;
    expect((await fetch(`${path}/metadata`, { method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ name: "denied", tags: [] }) })).status).toBe(404);
    expect((await fetch(path, { method: "DELETE", headers: auth })).status).toBe(404);
  });

  it("archives running batch history idempotently while retaining workflow data", async () => {
    await db.withTenant(toOrgId(ORG), (session) => session.query(`UPDATE interview_sessions SET digital_status='running' WHERE id=$1`, ["itv-f02-visible"]));
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await fetch(`${base}${itemPath}`, { method: "DELETE", headers: auth });
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({ interviewId: "itv-f02-visible", archived: true });
    }
    expect(await (await fetch(`${base}/interviews/digital`, { headers: auth })).json()).toEqual({ items: [] });
    const retained = await new PgDigitalInterviewRepository(db).findVisibleById(toOrgId(ORG), USER, "itv-f02-visible");
    expect(retained).not.toBeNull();
    await db.withTenant(toOrgId(ORG), async (session) => {
      const saved = await session.query(`SELECT archived,version::integer AS version,digital_status FROM interview_sessions WHERE id=$1`, ["itv-f02-visible"]);
      expect(saved.rows[0]).toMatchObject({ archived: true, version: 1, digital_status: "running" });
    });
  });

  it("manages quick interviews without dropping their messages or version", async () => {
    const repo = new PgDigitalInterviewRepository(db);
    const experts = await repo.listVisibleExperts({ orgId: toOrgId(ORG), viewerUserId: USER });
    const quick = await repo.createQuick({ orgId: toOrgId(ORG), actorId: USER, interviewId: "itv-f02-managed-quick", requestId: "request-f02-managed-quick", expert: experts[0]! });
    await repo.appendQuickExchange({ orgId: toOrgId(ORG), interviewId: quick.interviewId, expectedVersion: quick.version, userMessageId: "message-f02-managed-user", assistantMessageId: "message-f02-managed-assistant", question: "问题", answer: "回答", sourcePointers: [] });
    const path = `${base}/interviews/digital/${quick.interviewId}`;
    expect((await fetch(`${path}/metadata`, { method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ name: "快捷访谈新名称", tags: ["测试", "测试"] }) })).status).toBe(200);
    expect((await fetch(path, { method: "DELETE", headers: auth })).status).toBe(200);
    const restored = await new PgDigitalInterviewRepository(db).loadQuick(toOrgId(ORG), quick.interviewId);
    expect(restored?.messages).toHaveLength(2);
    expect(restored?.version).toBe(2);
    const history = await (await fetch(`${base}/interviews/digital`, { headers: auth })).json();
    expect(history.items.map((item: { interviewId: string }) => item.interviewId)).not.toContain(quick.interviewId);
  });
});


it("repairs incomplete analysis once and never overwrites saved analysis when both candidates lack useful content", async () => {
  const revisionId = "revision-analysis-quality-5819";
  await db.withTenant(toOrgId(ORG), async session => {
    await session.query(`INSERT INTO digital_interview_revisions(org_id,id,interview_id,revision_number,created_by) VALUES($1,$2,'itv-f02-visible',1,$3)`, [ORG, revisionId, USER]);
    await appendInterviewMarkdownDocument(session, {orgId:toOrgId(ORG),interviewId:"itv-f02-visible",revisionId,step:"intake",title:"需求",markdown:"# 需求\n研究教师备课的实际流程。",evidenceMode:"simulated",references:[],expectedVersion:0});
  });
  const reader = new PgInterviewMarkdownReader(db);
  const deps = {repo:new PgDigitalInterviewRepository(db),scope:new PgInterviewScopeRepository(db),decisions:new UuidDecisionIdFactory(),reader,modelProvider:"test",modelId:"analysis-5819",model:{complete:async()=>({text:teacherAnalysis})}};
  const before = await readInterviewMarkdown(deps,{orgId:toOrgId(ORG),viewerUserId:USER,interviewId:"itv-f02-visible"});
  let calls=0;
  deps.model.complete=async()=>({text:++calls===1 ? "# 备课科普\n备课有助于教学。" : teacherAnalysis});
  const input={orgId:toOrgId(ORG),viewerUserId:USER,interviewId:"itv-f02-visible",step:"analysis" as const,expectedVersion:before.version,expectedDocumentVersion:0};
  const repaired=await generateInterviewMarkdown(deps,input);
  expect(calls).toBe(2);expect(repaired.documents.find(d=>d.step==="analysis")?.markdown).toBe(teacherAnalysis);
  const saved=await readInterviewMarkdown(deps,{orgId:toOrgId(ORG),viewerUserId:USER,interviewId:"itv-f02-visible"});
  const analysis=saved.documents.find(d=>d.step==="analysis")!;
  calls=0;deps.model.complete=async()=>{calls++;return {text:"## 研究建议\n待补充"};};
  await expect(generateInterviewMarkdown(deps,{...input,expectedVersion:saved.version,expectedDocumentVersion:analysis.version})).rejects.toThrow("AI_GENERATION_UNAVAILABLE");
  expect(calls).toBe(2);expect(await readInterviewMarkdown(deps,{orgId:toOrgId(ORG),viewerUserId:USER,interviewId:"itv-f02-visible"})).toEqual(saved);
});

// Opt-in analysis-only receipt. Ordinary CI uses deterministic tests above; never spends model calls implicitly.
it.skipIf(process.env.WX_ANALYSIS_REAL_MODEL !== "1")("analysis-only live model generates and persists contextual research advice", async () => {
  const { interviewMarkdown } = await import("@repo/contracts");
  const { ConfiguredModelProvider, readModelProviderConfig } = await import("../../src/infrastructure/agent-run/configured-model-provider");
  const { mkdir, writeFile, unlink } = await import("node:fs/promises");
  const { execFileSync } = await import("node:child_process");
  const { join } = await import("node:path");
  for (const key of ["DASHSCOPE_API_KEY", "DASHSCOPE_BASE_URL", "DASHSCOPE_MODEL", "WX_ANALYSIS_EVIDENCE"]) if (!process.env[key]) throw new Error(`missing ${key}`);
  const evidence = process.env.WX_ANALYSIS_EVIDENCE!;
  await mkdir(evidence,{recursive:true,mode:0o700});
  const intake = "# 研究需求\n想研究每天晚睡对日常生活的影响，并了解为什么明知不舒服仍晚睡。希望通过访谈区分主动熬夜、轮班工作和照护安排，找到影响睡眠时长的约束。目前尚无受访记录。";
  const revisionId = "revision-live-analysis-5819";
  await db.withTenant(toOrgId(ORG), async session => {
    await session.query(`INSERT INTO digital_interview_revisions(org_id,id,interview_id,revision_number,created_by) VALUES($1,$2,'itv-f02-visible',1,$3)`,[ORG,revisionId,USER]);
    await appendInterviewMarkdownDocument(session,{orgId:toOrgId(ORG),interviewId:"itv-f02-visible",revisionId,step:"intake",title:"研究需求",markdown:intake,evidenceMode:"simulated",references:[],expectedVersion:0});
  });
  const provider = new ConfiguredModelProvider(readModelProviderConfig({...process.env,KERNEL_MODEL_PROVIDER:"dashscope",KERNEL_MODEL_API_KEY:process.env.DASHSCOPE_API_KEY,KERNEL_MODEL_BASE_URL:process.env.DASHSCOPE_BASE_URL,KERNEL_MODEL_TIMEOUT_MS:"120000",KERNEL_MODEL_MAX_OUTPUT_TOKENS:"4096"}));
  const events: {phase:string;outcome?:string}[] = [];
  let calls=0, dispatches=0;
  const model = {complete: async (request: Parameters<typeof provider.complete>[0]) => {
    if (++calls>1) throw new Error("analysis live probe permits only one model call; repair is covered deterministically");
    return provider.complete({...request,onProviderRequest:async event=>{
      if(event.phase==="started" && ++dispatches>1) throw new Error("analysis dispatch budget exceeded");
      events.push({phase:event.phase,...(event.outcome?{outcome:event.outcome}:{})});
    }});
  }};
  const reader=new PgInterviewMarkdownReader(db);
  const deps={repo:new PgDigitalInterviewRepository(db),scope:new PgInterviewScopeRepository(db),decisions:new UuidDecisionIdFactory(),reader,model,modelProvider:"dashscope",modelId:process.env.DASHSCOPE_MODEL!};
  const redact=async(name:string,body:string)=>{
    const raw=join(evidence,`${name}.private`), output=join(evidence,name);
    await writeFile(raw,body,{mode:0o600});
    try {execFileSync(process.execPath,["--import","tsx","../web/e2e/support/scrub-file.ts",raw,output],{cwd:process.cwd(),stdio:"pipe"});}
    finally {await unlink(raw);}
  };
  try {
    const before=await readInterviewMarkdown(deps,{orgId:toOrgId(ORG),viewerUserId:USER,interviewId:"itv-f02-visible"});
    const generated=await generateInterviewMarkdown(deps,{orgId:toOrgId(ORG),viewerUserId:USER,interviewId:"itv-f02-visible",step:"analysis",expectedVersion:before.version,expectedDocumentVersion:0});
    const document=generated.documents.find(d=>d.step==="analysis")!;
    const reread=await readInterviewMarkdown(deps,{orgId:toOrgId(ORG),viewerUserId:USER,interviewId:"itv-f02-visible"});
    await redact("analysis.md",document.markdown);
    await redact("receipt.json",JSON.stringify({provider:"dashscope",modelId:process.env.DASHSCOPE_MODEL,calls,dispatches,events,input:intake,documentVersion:document.version,contentHash:document.contentHash,missing:interviewMarkdown.projectInterviewAnalysis(document).missing,persisted:reread.documents.find(d=>d.step==="analysis")?.markdown===document.markdown},null,2));
    expect(calls).toBe(1);expect(dispatches).toBe(calls);expect(reread.documents.find(d=>d.step==="analysis")?.markdown).toBe(document.markdown);
  } catch(error) {
    await redact("failure.json",JSON.stringify({calls,dispatches,events,name:error instanceof Error?error.name:"unknown",message:error instanceof Error?error.message:"unknown"},null,2));
    throw new Error("analysis-only live verification failed; see redacted evidence");
  } finally { await provider.close(); }
},300000);

/** W001 technical slice: real role/UI/API/PG/Skill runner, synthetic model only.
 * Official candidate Skills remain pending. No distribution approval or external send. */
import { expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { agentRole, workflowRuntime, workContent } from "@repo/contracts";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { prepareOfficialWorkflowAdmin, readWorkflowJourneyApi as readApi, workflowJourneyShot as shot } from "./support/workflow-browser-journey";
const C = workflowRuntime.workflowRuntime;
const KEY = "research-to-brief";
const QUESTION = "请仅分析合成 Atlas 的首次导入反馈，不查询外部资料。";
const fill = (path: string, values: Record<string,string>) => path.replace(/:([A-Za-z]+)/g, (_, key: string) => encodeURIComponent(values[key]!));
async function login(page: Page, email: string, password: string) {
  await page.goto("/login"); await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password); await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
}
async function approve(page: Page, instanceId: string, stageId: string) {
  // Read the current authoritative gate; the UI confirms this same identity.
  const before = C.getInstance.out.parse(await readApi(page, fill(C.getInstance.path, {instanceId})));
  expect(before.openGate?.stageId).toBe(stageId); expect(before.openGate?.viewerCanDecide).toBe(true);
  const drawer = page.getByTestId("workflow-approval-drawer");
  await expect(drawer).toHaveAttribute("data-gate-id", before.openGate!.gateId);
  await drawer.getByTestId("workflow-approve").click();
  await expect(drawer.getByTestId("workflow-approve-confirm-text")).toBeVisible();
  const path = fill(C.approveGate.path, {instanceId, gateId:before.openGate!.gateId});
  const observed = page.waitForResponse(r => r.request().method()==="POST" && new URL(r.url()).pathname === `/__fullstack_api${path}`);
  await drawer.getByTestId("workflow-approve-confirm").click();
  const response = await observed; expect(response.ok()).toBe(true);
  return C.approveGate.out.parse(await response.json()).gate;
}
test.setTimeout(600_000);
test("D002 W001 v3: pinned Skill stages, independent review, saved brief and refresh; distribution held", async ({page, browser}, info) => {
  await prepareOfficialWorkflowAdmin(page, info);
  await page.goto("/org-admin/workflow-grants");
  await page.getByTestId("workflow-grants-tab-capability").click();
  const grant = page.getByTestId("workflow-grant-row-artifact.write");
  await grant.getByTestId("workflow-grant-edit").click();
  await page.getByTestId("workflow-grant-level-write").check();
  await page.getByTestId("workflow-grant-confirm").click();
  await expect(page.getByTestId("workflow-grant-dialog")).not.toBeVisible();
  const context = await browser.newContext({baseURL:info.project.use.baseURL});
  const member = await context.newPage();
  try {
    await login(member, FULLSTACK_E2E.memberEmail, FULLSTACK_E2E.memberPassword);
    await member.goto("/agent");
    const directory = agentRole.operations.listAgentDirectory.out.parse(await readApi(member,agentRole.operations.listAgentDirectory.path));
    const role = directory.items.find(r => r.avatar?.key === "dh-02-research-knowledge-analyst"); expect(role).toBeDefined();
    const profilePath = fill(agentRole.operations.getAgentDirectoryProfile.path,{agentId:role!.agentId});
    const profile = agentRole.operations.getAgentDirectoryProfile.out.parse(await readApi(member,profilePath));
    expect(profile.pinnedSkillVersionIds).toEqual([]);
    const scope = profile as typeof profile & {pendingSkillBindings:{stableId:string;versionId?:string;contentDigest:string}[]};
    expect(scope.pendingSkillBindings).toHaveLength(10);
    await member.getByTestId(`agent-card-${role!.agentId}`).click();
    await member.getByTestId("agent-card-details").getByTestId("agent-card-view-detail").click();
    await expect(member.getByTestId("agent-detail-name")).toContainText("研究与知识分析师");
    await member.getByTestId("workflow-run-entry").click();
    await member.getByTestId(`workflow-run-start-${KEY}`).click();
    const form=member.getByTestId(`workflow-run-form-${KEY}`); await expect(form).toBeVisible();
    await form.getByTestId("workflow-run-input-question").fill(QUESTION);
    await shot(member,info,"r2-01-D002-question-form");
    const started=member.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname===`/__fullstack_api${fill(C.startInstance.path,{key:KEY})}`);
    await form.getByTestId("workflow-run-form-submit").click();
    const response=await started; expect(response.status()).toBe(201);
    expect(C.startInstance.in.parse(response.request().postDataJSON())).toMatchObject({version:3,agentId:role!.agentId,input:{question:QUESTION}});
    await member.waitForURL(url=>/^\/workflows\/runs\/[^/]+$/.test(url.pathname));
    const instanceId=new URL(member.url()).pathname.split("/").at(-1)!;
    const projection=()=>readApi(member,fill(C.getInstance.path,{instanceId})).then(x=>C.getInstance.out.parse(x));
    await expect.poll(async()=>(await projection()).openGate?.stageId).toBe("scope");
    expect((await approve(member,instanceId,"scope")).decidedBy).toBe(FULLSTACK_E2E.memberUserId);
    await expect.poll(async()=>(await projection()).openGate?.stageId,{timeout:120_000}).toBe("review_brief");
    const pending=await projection(); expect(pending.openGate?.viewerCanDecide).toBe(false);
    expect(pending.stages.filter(s=>s.status==="succeeded").map(s=>s.stageId)).toEqual(["scope","search","synthesize","audit","risk","draft","citation_check"]);
    await shot(member,info,"r2-02-independent-review-required");
    await page.goto(`/workflows/runs/${instanceId}`);
    await expect.poll(async()=>C.getInstance.out.parse(await readApi(page,fill(C.getInstance.path,{instanceId}))).openGate?.viewerCanDecide).toBe(true);
    const review=await approve(page,instanceId,"review_brief"); expect(review.decidedBy).toBe(FULLSTACK_E2E.adminUserId);
    await expect.poll(async()=>(await projection()).openGate?.stageId,{timeout:120_000}).toBe("distribute");
    const held=await projection(); expect(held.status).toBe("awaiting_gate_decision");
    const effect=held.effects.find(e=>e.stageId==="publish"); expect(effect).toMatchObject({capabilityCategory:"artifact.write",status:"finalized"});
    expect(held.effects).toHaveLength(1);
    const require=createRequire(resolve(process.cwd(),"../api/package.json"));
    const {Client}=require("pg");
    expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);
    expect(process.env.PGHOST).toBe("127.0.0.1");
    const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,
      user:process.env.MIGRATION_DB_USER ?? "postgres",password:process.env.MIGRATION_DB_PASSWORD ?? "postgres_dev"});
    await db.connect();
    let persisted: unknown;
    try {
      // Read-only evidence from this test's isolated database. No catalog promotion.
      const rows=await db.query("SELECT content FROM workflow_stage_outputs WHERE instance_id=$1 AND stage_id='publish'",[instanceId]);
      const artifact=rows.rows[0].content.output.artifact;
      const version=await db.query("SELECT id,artifact_id,content_hash,creator_kind,agent_run_id FROM artifact_versions WHERE id=$1",[artifact.versionId]);
      expect(version.rows[0]).toMatchObject({id:artifact.versionId,artifact_id:artifact.artifactId,content_hash:artifact.contentHash,creator_kind:"user",agent_run_id:null});
      const methods=await db.query("SELECT e.stable_id,v.id,v.semantic_label,f.content FROM skill_catalog_entries e JOIN skill_versions v ON v.org_id=e.org_id AND v.skill_id=e.skill_id JOIN skill_version_files f ON f.org_id=v.org_id AND f.version_id=v.id WHERE e.org_id=$1 AND e.stable_id=ANY($2) AND v.semantic_label=$3 AND f.path=$4",[held.orgId,["S003","S063","S171","S010","S020"],"1.0.0","SKILL.md"]);
      expect(new Set(methods.rows.map((r: {stable_id:string})=>r.stable_id)).size).toBe(5);
      const pinnedMethods=methods.rows.map((r: {stable_id:string;id:string;semantic_label:string;content:Buffer})=>({stableId:r.stable_id,versionId:r.id,semanticVersion:r.semantic_label,sha256:createHash("sha256").update(r.content).digest("hex")}));
      const candidate=await db.query("SELECT e.stable_id,e.channel,v.id,v.semantic_label,v.content_digest,g.status AS gate_status FROM skill_catalog_entries e JOIN skill_versions v ON v.org_id=e.org_id AND v.skill_id=e.skill_id LEFT JOIN skill_gate_records g ON g.org_id=v.org_id AND g.skill_id=v.skill_id AND g.skill_version_id=v.id WHERE e.org_id=$1 AND e.stable_id=$2 AND v.semantic_label=$3",[held.orgId,"S169","1.0.0"]);
      expect(candidate.rows[0]).toMatchObject({stable_id:"S169",channel:"candidate",semantic_label:"1.0.0"});
      persisted={stageOutput:rows.rows[0],version:version.rows[0],pinnedMethods,candidateVerification:candidate.rows};
    } finally {await db.end();}
    const outputPath=fill(workContent.operations.getInstanceOutput.path,{instanceId});
    const output=workContent.operations.getInstanceOutput.out.parse(await readApi(member,outputPath));
    expect(output.outcome).toBe("with_holds");
    expect(output.file?.markdown).toContain("合成 Atlas");
    expect(output.output).toMatchObject({kind:"research_brief",claims:[{evidenceRefs:["synthetic:cloud-r2-atlas"]}]});
    await member.getByTestId("workflow-stage-publish").locator('a[data-testid^="workflow-output-"]').click();
    await expect(member.getByTestId("workflow-output-brief")).toBeVisible();
    await expect(member.getByTestId("workflow-saved-file")).toHaveAttribute("data-version-id",output.file!.versionId);
    await shot(member,info,"r2-03-persisted-brief");
    await member.reload({waitUntil:"domcontentloaded"});
    await expect(member.getByTestId("workflow-output-brief")).toBeVisible();
    expect(await readApi(member,outputPath)).toEqual(output);
    expect((await projection()).effects).toEqual(held.effects);
    expect((await projection()).openGate?.gateId).toBe(held.openGate!.gateId);
    await shot(member,info,"r2-04-brief-after-reload");
    const afterProfile=agentRole.operations.getAgentDirectoryProfile.out.parse(await readApi(member,profilePath));
    expect(afterProfile.pinnedSkillVersionIds).toEqual([]);
    expect((afterProfile as typeof scope).pendingSkillBindings).toEqual(scope.pendingSkillBindings);
    await info.attach("r2-research-evidence",{contentType:"application/json",body:Buffer.from(JSON.stringify({
      instanceId,role,profile,review,held,output,persisted,question:QUESTION,
      boundary:{real:"browser/API/PG/role/Skill runner/pinned instructions/materialization",controlled:"W001-only synthetic model outputs and search materials; no external or knowledge lookup",officialSkillPromotion:false,distribution:"held, not approved or executed",realModelQuality:"NOT_VERIFIED"},
    },null,2))});
  } finally {await context.close();}
});

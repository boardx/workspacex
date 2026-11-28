/** W001 technical slice: real role/UI/API/PG/Skill runner, synthetic model only.
 * Official candidate Skills remain pending. No distribution approval or external send. */
import { expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { agentRole, workflowRuntime, workContent } from "@repo/contracts";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { prepareOfficialWorkflowAdmin, readWorkflowJourneyApi as readApi, workflowJourneyShot as shot } from "./support/workflow-browser-journey";
const C = workflowRuntime.workflowRuntime;
const KEY = "research-to-brief";
const RESEARCH_ACTOR = { userId: FULLSTACK_E2E.guidedResearchUserId, email: FULLSTACK_E2E.guidedResearchEmail, password: FULLSTACK_E2E.password };
const QUESTION = "请仅分析合成 Atlas 的首次导入反馈，不查询外部资料。";
const fill = (path: string, values: Record<string,string>) => path.replace(/:([A-Za-z]+)/g, (_, key: string) => encodeURIComponent(values[key]!));
async function login(page: Page, email: string, password: string) {
  await page.goto("/login"); await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill(password); await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/);
}
async function openEvidenceDb() {
  const require=createRequire(resolve(process.cwd(),"../api/package.json")); const {Client}=require("pg");
  expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/); expect(process.env.PGHOST).toBe("127.0.0.1");
  const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,
    user:process.env.MIGRATION_DB_USER ?? "postgres",password:process.env.MIGRATION_DB_PASSWORD ?? "postgres_dev"});
  await db.connect(); return db;
}
async function billingSnapshot() {
  const db=await openEvidenceDb();
  try {
    const organization=(await db.query("SELECT o.id,o.kind,p.plan,p.billing_generation FROM organizations o LEFT JOIN organization_plans p ON p.org_id=o.id WHERE o.id=$1",[FULLSTACK_E2E.orgId])).rows[0];
    const members=(await db.query("SELECT org_id,user_id,org_role FROM org_memberships WHERE org_id=$1 AND user_id=ANY($2) ORDER BY user_id",[FULLSTACK_E2E.orgId,[FULLSTACK_E2E.memberUserId,RESEARCH_ACTOR.userId,FULLSTACK_E2E.adminUserId]])).rows;
    const wallets=(await db.query("SELECT wallet_id,owner_type,owner_id,balance::text,total_purchased,total_granted FROM credit_wallets WHERE (owner_type='user' AND owner_id=ANY($1)) OR (owner_type='team' AND owner_id=$2) ORDER BY owner_id",[[FULLSTACK_E2E.memberUserId,RESEARCH_ACTOR.userId,FULLSTACK_E2E.adminUserId],FULLSTACK_E2E.orgId])).rows;
    const requests=(await db.query("SELECT r.request_id,r.user_id,r.org_id,r.model_provider,r.model_id,r.run_id,r.state,r.start_facts,r.usage_facts,r.debited_hundredths::text,w.owner_type,w.owner_id FROM credit_consumption_requests r JOIN credit_wallets w USING(wallet_id) WHERE r.org_id=$1 ORDER BY r.created_at",[FULLSTACK_E2E.orgId])).rows;
    const transactions=(await db.query("SELECT t.source_id,t.credits::text,t.direction,t.balance_after::text,w.owner_type,w.owner_id FROM credit_transactions t JOIN credit_wallets w USING(wallet_id) WHERE t.type='consume' AND w.owner_type='user' AND w.owner_id=ANY($1)",[[FULLSTACK_E2E.memberUserId,RESEARCH_ACTOR.userId,FULLSTACK_E2E.adminUserId]])).rows;
    const instances=(await db.query("SELECT id,agent_id,agent_version_id,initiator_user_id,workflow_key,definition_version,status,reason_code FROM workflow_instances WHERE org_id=$1 ORDER BY created_at",[FULLSTACK_E2E.orgId])).rows;
    return {organization,members,wallets,requests,transactions,instances};
  } finally {await db.end();}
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
test("D003 refuses W001 without creating an instance or charging the funded member", async ({page, browser}, info) => {
  await prepareOfficialWorkflowAdmin(page, info);
  const memberContext=await browser.newContext({baseURL:info.project.use.baseURL});
  const member=await memberContext.newPage();
  try {
  await login(member, RESEARCH_ACTOR.email, RESEARCH_ACTOR.password);
  const before=await billingSnapshot();
  const directory=agentRole.operations.listAgentDirectory.out.parse(await readApi(member,agentRole.operations.listAgentDirectory.path));
  const role=directory.items.find(r=>r.avatar?.key==="dh-03-product-manager"); expect(role).toBeDefined();
  await member.goto("/agent"); await member.getByTestId(`agent-card-${role!.agentId}`).click();
  await member.getByTestId("agent-card-details").getByTestId("agent-card-view-detail").click();
  await expect(member.getByTestId("agent-detail-name")).toContainText("产品经理");
  const runnable=C.listRunnableWorkflows.out.parse(await readApi(member,fill(C.listRunnableWorkflows.path,{agentId:role!.agentId})));
  expect(runnable.items.some(item=>item.key===KEY)).toBe(false);
  await member.getByTestId("workflow-run-entry").click();
  await expect(member.getByTestId(`workflow-run-start-${KEY}`)).toHaveCount(0);
  const payload={key:KEY,version:3,agentId:role!.agentId,requestId:randomUUID(),input:{question:QUESTION}};
  const refused=await member.evaluate(async ({path,payload})=>{
    const token=localStorage.getItem("wsx.sessionToken");
    const response=await fetch(`/__fullstack_api${path}`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify(payload)});
    return {status:response.status,body:await response.json()};
  },{path:fill(C.startInstance.path,{key:KEY}),payload});
  expect(refused.status).toBe(403);
  expect(refused.body).toMatchObject({code:"workflow_not_allowed",allowlistHint:{code:"workflow_not_allowlisted",requestedWorkflowId:"W001"}});
  expect(await billingSnapshot()).toEqual(before);
  const db=await openEvidenceDb();
  try{expect((await db.query("SELECT count(*)::int AS n FROM workflow_instances WHERE org_id=$1 AND agent_id=$2",[FULLSTACK_E2E.orgId,role!.agentId])).rows[0].n).toBe(0);}finally{await db.end();}
  await shot(member,info,"r3-D003-W001-refused");
  await info.attach("r3-role-boundary",{contentType:"application/json",body:Buffer.from(JSON.stringify({role,runnable,refused,billingUnchanged:true,instances:0},null,2))});
  } finally {await memberContext.close();}
});

test("D002 W001 v3: pinned Skill stages, independent review, saved brief and refresh; distribution held", async ({page, browser}, info) => {
  await prepareOfficialWorkflowAdmin(page, info);
  const billingBefore=await billingSnapshot();
  expect(billingBefore.members.find((m:{user_id:string})=>m.user_id===RESEARCH_ACTOR.userId)).toMatchObject({org_role:"consultant",org_id:FULLSTACK_E2E.orgId});
  expect(billingBefore.wallets.find((w:{owner_id:string})=>w.owner_id===RESEARCH_ACTOR.userId)).toMatchObject({owner_type:"user",balance:"20000.00"});
  expect(billingBefore.wallets.find((w:{owner_id:string})=>w.owner_id===FULLSTACK_E2E.memberUserId)).toBeUndefined();
  await info.attach("r3-billing-before",{contentType:"application/json",body:Buffer.from(JSON.stringify(billingBefore,null,2))});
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
    await login(member, RESEARCH_ACTOR.email, RESEARCH_ACTOR.password);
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
    await shot(member,info,"r3-01-D002-question-form");
    const started=member.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname===`/__fullstack_api${fill(C.startInstance.path,{key:KEY})}`);
    await form.getByTestId("workflow-run-form-submit").click();
    const response=await started; expect(response.status()).toBe(201);
    expect(C.startInstance.in.parse(response.request().postDataJSON())).toMatchObject({version:3,agentId:role!.agentId,input:{question:QUESTION}});
    await member.waitForURL(url=>/^\/workflows\/runs\/[^/]+$/.test(url.pathname));
    const instanceId=new URL(member.url()).pathname.split("/").at(-1)!;
    const projection=()=>readApi(member,fill(C.getInstance.path,{instanceId})).then(x=>C.getInstance.out.parse(x));
    await expect.poll(async()=>(await projection()).openGate?.stageId).toBe("scope");
    expect((await approve(member,instanceId,"scope")).decidedBy).toBe(RESEARCH_ACTOR.userId);
    await expect.poll(async()=>(await projection()).openGate?.stageId,{timeout:120_000}).toBe("review_brief");
    const pending=await projection(); expect(pending.openGate?.viewerCanDecide).toBe(false);
    expect(pending.stages.filter(s=>s.status==="succeeded").map(s=>s.stageId)).toEqual(["scope","search","synthesize","audit","risk","draft","citation_check"]);
    await shot(member,info,"r3-02-independent-review-required");
    await page.goto(`/workflows/runs/${instanceId}`);
    await expect.poll(async()=>C.getInstance.out.parse(await readApi(page,fill(C.getInstance.path,{instanceId}))).openGate?.viewerCanDecide).toBe(true);
    const review=await approve(page,instanceId,"review_brief"); expect(review.decidedBy).toBe(FULLSTACK_E2E.adminUserId);
    await expect.poll(async()=>(await projection()).openGate?.stageId,{timeout:120_000}).toBe("distribute");
    const held=await projection(); expect(held.status).toBe("awaiting_gate_decision");
    const effect=held.effects.find(e=>e.stageId==="publish"); expect(effect).toMatchObject({capabilityCategory:"artifact.write",status:"finalized"});
    expect(held.effects).toHaveLength(1);
    const db=await openEvidenceDb();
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
      const s003=await db.query("SELECT e.stable_id,e.channel,v.id,v.semantic_label,v.content_digest,g.status AS gate_status FROM skill_catalog_entries e JOIN skill_versions v ON v.org_id=e.org_id AND v.skill_id=e.skill_id LEFT JOIN skill_gate_records g ON g.org_id=v.org_id AND g.skill_id=v.skill_id AND g.skill_version_id=v.id WHERE e.org_id=$1 AND e.stable_id=$2 AND v.semantic_label=ANY($3) ORDER BY v.semantic_label",[held.orgId,"S003",["1.0.0","1.0.1"]]);
      persisted={stageOutput:rows.rows[0],version:version.rows[0],pinnedMethods,candidateVerification:candidate.rows,s003QualificationByVersion:s003.rows};
    } finally {await db.end();}
    const outputPath=fill(workContent.operations.getInstanceOutput.path,{instanceId});
    const output=workContent.operations.getInstanceOutput.out.parse(await readApi(member,outputPath));
    expect(output.outcome).toBe("with_holds");
    expect(output.file?.markdown).toContain("合成 Atlas");
    expect(output.output).toMatchObject({kind:"research_brief",claims:[{evidenceRefs:["synthetic:cloud-r2-atlas"]}]});
    await member.getByTestId("workflow-stage-publish").locator('a[data-testid^="workflow-output-"]').click();
    await expect(member.getByTestId("workflow-output-brief")).toBeVisible();
    await expect(member.getByTestId("workflow-saved-file")).toHaveAttribute("data-version-id",output.file!.versionId);
    await shot(member,info,"r3-03-persisted-brief");
    await member.reload({waitUntil:"domcontentloaded"});
    await expect(member.getByTestId("workflow-output-brief")).toBeVisible();
    expect(await readApi(member,outputPath)).toEqual(output);
    expect((await projection()).effects).toEqual(held.effects);
    expect((await projection()).openGate?.gateId).toBe(held.openGate!.gateId);
    await shot(member,info,"r3-04-brief-after-reload");
    const afterProfile=agentRole.operations.getAgentDirectoryProfile.out.parse(await readApi(member,profilePath));
    expect(afterProfile.pinnedSkillVersionIds).toEqual([]);
    expect((afterProfile as typeof scope).pendingSkillBindings).toEqual(scope.pendingSkillBindings);
    const billingAfter=await billingSnapshot();
    const own=billingAfter.requests.filter((r:{user_id:string})=>r.user_id===RESEARCH_ACTOR.userId);
    expect(billingAfter.requests).toHaveLength(5);
    expect(own).toHaveLength(5);
    for(const r of own) expect(r).toMatchObject({user_id:RESEARCH_ACTOR.userId,org_id:FULLSTACK_E2E.orgId,owner_type:"user",owner_id:RESEARCH_ACTOR.userId,state:"settled",debited_hundredths:"2",start_facts:{orgId:FULLSTACK_E2E.orgId,userId:RESEARCH_ACTOR.userId,callPurpose:"auxiliary"}});
    const debits=billingAfter.transactions.filter((r:{owner_id:string})=>r.owner_id===RESEARCH_ACTOR.userId);
    expect(debits).toHaveLength(5);
    for(const debit of debits) expect(debit).toMatchObject({owner_type:"user",owner_id:RESEARCH_ACTOR.userId,credits:"0.02",direction:-1});
    expect(billingAfter.wallets.find((w:{owner_id:string})=>w.owner_id===RESEARCH_ACTOR.userId)).toMatchObject({balance:"19999.90"});
    expect(billingAfter.wallets.find((w:{owner_id:string})=>w.owner_id===FULLSTACK_E2E.adminUserId)).toEqual(billingBefore.wallets.find((w:{owner_id:string})=>w.owner_id===FULLSTACK_E2E.adminUserId));
    expect(billingAfter.requests.filter((r:{user_id:string})=>r.user_id===FULLSTACK_E2E.memberUserId)).toHaveLength(0);
    await info.attach("r3-billing-after",{contentType:"application/json",body:Buffer.from(JSON.stringify(billingAfter,null,2))});
    await info.attach("r3-research-evidence",{contentType:"application/json",body:Buffer.from(JSON.stringify({
      instanceId,role,profile,review,held,output,persisted,question:QUESTION,
      boundary:{real:"browser/API/PG/role/Skill runner/pinned instructions/materialization",controlled:"W001-only synthetic outputs/materials and declared 11-token usage receipts; not measured vendor usage or real search",officialSkillPromotion:false,distribution:"held, not approved or executed",realModelQuality:"NOT_VERIFIED"},
    },null,2))});
  } finally {
    try {await info.attach("r3-final-billing-snapshot",{contentType:"application/json",body:Buffer.from(JSON.stringify(await billingSnapshot(),null,2))});}
    finally {await context.close();}
  }
});

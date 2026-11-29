import {createRequire} from 'node:module';
import {resolve} from 'node:path';
/** W029 business-input browser acceptance; loopback model quality remains unverified. */
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { agentRole, workContent, workflowCapabilityGrants, workflowRuntime } from "@repo/contracts";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { prepareOfficialWorkflowAdmin, readWorkflowJourneyApi as readApi, workflowJourneyShot as shot } from "./support/workflow-browser-journey";

const C = workflowRuntime.workflowRuntime;
const KEY = "problem-to-prd";
const RAW_INPUT = "合成 Cedar 访谈观察：12条团队反馈中8条提到评审交接反复返工。请框定共同问题、保留假设及低成本实验验收条件，仅用这些合成声明，不访问外部资料。";
const GATES = ["frame_gate", "target_gate", "solution_gate", "prd_gate"] as const;
const fill = (path: string, params: Record<string, string>) => path.replace(/:([A-Za-z]+)/g, (_, key: string) => encodeURIComponent(params[key]!));
test.use({ trace: "on", screenshot: "on" });
test.setTimeout(600_000);

test("D011 funded ordinary member W029: existing initiator gates, immutable PRD, method coordinates and other-member isolation", async ({ page, browser }, info) => {
  await info.attach("verification-boundary", { body: Buffer.from(JSON.stringify({
    browserApiDatabase: "real", upstream: "existing fullstack loopback", realModelQuality: "BLOCKED: model credentials absent",
    triggerSchema: "v2 required rawInput", inputEvidence: "Real UI and observed POST; frozen database/stage input is covered separately by API integration tests",
    scope: "business input submission, workflow/grant/approval/output persistence; sales/CRM excluded",
  }, null, 2)), contentType: "application/json" });
  await prepareOfficialWorkflowAdmin(page, info);
  await test.step("administrator grants artifact.write and notify.inapp in the real settings UI", async () => {
    await page.goto("/org-admin/workflow-grants");
    await page.getByTestId("workflow-grants-tab-capability").click();
    for (const category of ["artifact.write", "notify.inapp"]) {
      const current = workflowCapabilityGrants.operations.listWorkflowCapabilityGrants.out.parse(
        await readApi(page, workflowCapabilityGrants.operations.listWorkflowCapabilityGrants.path),
      ).grants.find(g => g.capabilityCategory === category);
      const row = page.getByTestId(`workflow-grant-row-${category}`);
      await expect(row).toBeVisible();
      if (!current?.authorized || current.sideEffectCap !== "write") {
        await row.getByTestId("workflow-grant-edit").click();
        await page.getByTestId("workflow-grant-level-write").check();
        const path = fill(workflowCapabilityGrants.operations.setWorkflowCapabilityGrant.path, { capabilityCategory: category });
        const response = page.waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === `/__fullstack_api${path}`);
        await page.getByTestId("workflow-grant-confirm").click();
        expect((await response).ok()).toBe(true);
        await expect(page.getByTestId("workflow-grant-dialog")).not.toBeVisible();
      }
      const saved = workflowCapabilityGrants.operations.listWorkflowCapabilityGrants.out.parse(
        await readApi(page, workflowCapabilityGrants.operations.listWorkflowCapabilityGrants.path),
      ).grants.find(g => g.capabilityCategory === category);
      expect(saved).toMatchObject({ authorized: true, sideEffectCap: "write" });
      await shot(page, info, `03-grant-${category.replaceAll(".", "-")}`);
    }
  });
  const memberContext=await browser.newContext({baseURL:info.project.use.baseURL});
  try{
  page=await memberContext.newPage();
  await page.goto('/login');await page.getByTestId('login-email').fill(FULLSTACK_E2E.guidedResearchEmail);await page.getByTestId('login-password').fill(FULLSTACK_E2E.password);await page.getByTestId('login-submit').click();await expect(page).toHaveURL(/\/home$/);
  const directory = agentRole.operations.listAgentDirectory.out.parse(await readApi(page, agentRole.operations.listAgentDirectory.path)).items;
  const pm = directory.find(c => c.avatar?.key === "dh-11-design-thinking-expert" && c.catalogSource === "official");
  expect(pm).toBeDefined();
  const runnable = C.listRunnableWorkflows.out.parse(await readApi(page, fill(C.listRunnableWorkflows.path, { agentId: pm!.agentId })));
  const definition = runnable.items.find(w => w.key === KEY);
  expect(definition, "W029 must really be published for this pinned official role").toBeDefined();
  expect(definition!.version).toBe(2);
  expect(definition!.inputSchema.required).toContain("rawInput");
  expect(definition!.inputSchema.properties).toMatchObject({ rawInput: { type: "string", minLength: 1, maxLength: 2000 } });
  let instanceId = "";
  await test.step("AgentDetail WorkflowRunEntry submits a real product problem to W029 v2", async () => {
    await page.goto('/agent');await page.getByTestId(`agent-card-${pm!.agentId}`).click();await page.getByTestId('agent-card-details').getByTestId('agent-card-view-detail').click();
    await expect(page.getByTestId("agent-detail-workflows")).toBeVisible();
    await page.getByTestId("workflow-run-entry").click();
    await expect(page.getByTestId(`workflow-run-start-${KEY}`)).toBeVisible();
    await shot(page, info, "04-direct-role-workflow-picker");
    await page.getByTestId(`workflow-run-start-${KEY}`).click();
    const form = page.getByTestId(`workflow-run-form-${KEY}`);
    await expect(form).toBeVisible();
    await form.getByTestId("workflow-run-input-rawInput").fill(RAW_INPUT);
    await shot(page, info, "04-product-problem-entered");
    const path = fill(C.startInstance.path, { key: KEY });
    const observed = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === `/__fullstack_api${path}`);
    await form.getByTestId("workflow-run-form-submit").click();
    const response = await observed;
    expect(response.status()).toBe(201);
    const input = C.startInstance.in.parse(response.request().postDataJSON());
    expect(input).toMatchObject({ key: KEY, agentId: pm!.agentId, version: 2, input: { rawInput: RAW_INPUT } });
    expect(input.input).toEqual({ rawInput: RAW_INPUT });
    // The production entry hard-navigates after parsing its start receipt.
    // Chromium can discard that old document's response body on navigation;
    // read the actual destination and verify it through the authoritative API.
    await page.waitForURL(url => /^\/workflows\/runs\/[^/]+$/.test(url.pathname));
    instanceId = decodeURIComponent(new URL(page.url()).pathname.split("/").at(-1)!);
    expect(C.getInstance.out.parse(await readApi(page, fill(C.getInstance.path, { instanceId }))))
      .toMatchObject({ instanceId, agentId: pm!.agentId, agentVersionId: pm!.versionId });
    await info.attach("business-input-submission", { body: Buffer.from(JSON.stringify({ definitionVersion: definition!.version,
      inputSchema: definition!.inputSchema, actualSubmittedInput: input.input, status: "PASS: actual browser POST accepted the exact authored input",
      stageInputEvidence: "Separate real PostgreSQL/API integration test; instance projection does not expose private trigger input" }, null, 2)), contentType: "application/json" });
    await expect(page).toHaveURL(new RegExp(`/workflows/runs/${instanceId}$`));
    await shot(page, info, "05-w029-started");
  });
  const projection = async () => C.getInstance.out.parse(await readApi(page, fill(C.getInstance.path, { instanceId })));
  let approvedContent:ReturnType<typeof workContent.PrdApprovalSnapshot.parse>|null=null;
  const approved: { gateId: string; stageId: string; decidedBy: string | null }[] = [];
  for (const [index, stageId] of GATES.entries()) {
    await test.step(`${stageId}: user approves and confirms the real gate`, async () => {
      await expect.poll(async () => (await projection()).openGate?.stageId, { timeout: 120_000 }).toBe(stageId);
      const before = await projection();
      expect(before).toMatchObject({ status: "awaiting_gate_decision", agentId: pm!.agentId, agentVersionId: pm!.versionId });
      const gate = before.openGate!;
      expect(gate.viewerCanDecide).toBe(true);
      if(stageId==="prd_gate"){
        approvedContent=workContent.PrdApprovalSnapshot.parse(gate.effectPreview.payloadPreview.contentApproval);
        expect(approvedContent.sources.find(s=>s.stageId==='revise')?.pinnedSkills).toEqual([{stableId:'S067',version:'1.0.0'}]);
        expect(String(gate.effectPreview.payloadPreview.body)).toContain('合成修订标记');
        await page.reload();
        expect((await projection()).openGate?.effectPreview).toEqual(gate.effectPreview);
      }
      const drawer = page.getByTestId("workflow-approval-drawer");
      await expect(drawer).toHaveAttribute("data-gate-id", gate.gateId);
      if(stageId==='prd_gate'){
        const preview=drawer.getByTestId('workflow-approval-preview');
        await expect(preview).toContainText('合成修订标记');
        await preview.scrollIntoViewIfNeeded();
        await shot(page,info,'R23-G4-visible-revised-content');
        const details=drawer.getByTestId('workflow-approval-tech-details');await details.locator('summary').click();
        await expect(drawer.getByTestId('workflow-approval-preview-raw')).toContainText(approvedContent!.contentHash);
        await drawer.getByTestId('workflow-approval-preview-raw').scrollIntoViewIfNeeded();await shot(page,info,'R23-G4-visible-binding');
      }

      await shot(page, info, `06-${index + 1}-${stageId}-pending`);
      await drawer.getByTestId("workflow-approve").click();
      await expect(drawer.getByTestId("workflow-approve-confirm-text")).toBeVisible();
      await shot(page, info, `06-${index + 1}-${stageId}-confirm`);
      const path = fill(C.approveGate.path, { instanceId, gateId: gate.gateId });
      const observed = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === `/__fullstack_api${path}`);
      await drawer.getByTestId("workflow-approve-confirm").click();
      const response = await observed;
      expect(response.ok()).toBe(true);
      const receipt = C.approveGate.out.parse(await response.json());
      expect(receipt.gate).toMatchObject({ gateId: gate.gateId, stageId, decision: "approved", decidedBy: FULLSTACK_E2E.guidedResearchUserId });
      approved.push({ gateId: receipt.gate.gateId, stageId, decidedBy: receipt.gate.decidedBy });
      await expect.poll(async () => (await projection()).stages.find(s => s.stageId === stageId)?.status, { timeout: 120_000 }).toBe("succeeded");
    });
  }
  await test.step("finished run exposes the persisted PRD; reloading preserves the same output", async () => {
    await expect.poll(async () => (await projection()).status, { timeout: 120_000 }).toBe("succeeded");
    await expect(page.getByTestId("workflow-run-panel")).toHaveAttribute("data-status", "succeeded");
    const finished = await projection();
    expect(finished.stages.every(s => s.status === "succeeded")).toBe(true);
    for (const [stageId, category] of [["persist", "artifact.write"], ["notify", "notify.inapp"]]) {
      expect(finished.effects.filter(e => e.stageId === stageId && e.capabilityCategory === category)).toHaveLength(1);
      expect(finished.effects.find(e => e.stageId === stageId)?.status).toBe("finalized");
    }
    const approvals = C.listMyApprovals.out.parse(await readApi(page, `${C.listMyApprovals.path}?includeDecided=true`)).items.filter(a => a.instanceId === instanceId);
    expect(approvals).toHaveLength(4);
    expect(approvals.every(a => a.gate.decision === "approved")).toBe(true);
    const path = fill(workContent.operations.getInstanceOutput.path, { instanceId });
    const output = workContent.operations.getInstanceOutput.out.parse(await readApi(page, path));
    expect(output).toMatchObject({ instanceId, outcome: "complete", output: { kind: "prd" } });
    await shot(page, info, "07-w029-succeeded");
    await page.getByTestId("workflow-stage-persist").locator('a[data-testid^="workflow-output-"]').click();
    await expect(page.getByTestId("workflow-output-prd")).toBeVisible();
    await expect(page.getByTestId("workflow-prd-approval-binding")).toHaveAttribute("data-status","approved_current");
    expect(output.file?.markdown).toContain("## 需求");
    expect(workContent.PrdArtifact.parse(output.output).problem.text).toBe(RAW_INPUT);
    expect(output.file?.markdown).toContain("合成 Cedar 访谈观察");
    expect(approvedContent).not.toBeNull();
    expect(output.file?.contentHash).toBe(approvedContent!.contentHash);
    expect(output.prdApproval).toMatchObject({status:'approved_current',versionId:output.file!.versionId,contentHash:approvedContent!.contentHash,snapshot:approvedContent});
    expect(workContent.PrdArtifact.parse(output.output).digest).toBe(approvedContent!.prdDigest);
    expect(output.file?.markdown).toContain("合成修订标记");
    expect(output.file?.markdown).not.toContain("合成草稿标记");
    await expect(page.getByTestId("workflow-saved-file")).toHaveAttribute("data-version-id", output.file!.versionId);
    await page.getByTestId("workflow-saved-file-preview").locator("summary").click();
    await expect(page.getByTestId("workflow-saved-file-preview")).toHaveAttribute("open", "");
    const downloadEvent = page.waitForEvent("download");
    await page.getByTestId("workflow-saved-file-download").click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toMatch(/\.md$/);
    expect(await readFile((await download.path())!, "utf8")).toBe(output.file!.markdown);
    await shot(page, info, "08-persisted-prd");
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("workflow-output-prd")).toBeVisible();
    await expect(page.getByTestId("workflow-prd-approval-binding")).toHaveAttribute("data-status","approved_current");
    await expect(page.getByTestId("workflow-saved-file")).toHaveAttribute("data-version-id", output.file!.versionId);
    expect(workContent.operations.getInstanceOutput.out.parse(await readApi(page, path))).toEqual(output);
    expect((await projection()).effects).toEqual(finished.effects);
    await shot(page, info, "09-prd-after-reload");
    const requestAs=async(email:string,password:string,path:string)=>{
      const context=await browser.newContext({baseURL:info.project.use.baseURL});
      try{const outsider=await context.newPage();await outsider.goto('/login');await outsider.getByTestId('login-email').fill(email);await outsider.getByTestId('login-password').fill(password);await outsider.getByTestId('login-submit').click();await expect(outsider).toHaveURL(/\/home$/);return await outsider.evaluate(async path=>{const r=await fetch('/__fullstack_api'+path,{headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`}});return {status:r.status,body:await r.json()};},path);}finally{await context.close();}
    };
    const isolation=[];
    for(const path of [fill(C.getInstance.path,{instanceId}),fill(workContent.operations.getInstanceOutput.path,{instanceId})]){
      const denied=await requestAs(FULLSTACK_E2E.memberEmail,FULLSTACK_E2E.memberPassword,path);expect(denied.status).toBe(404);expect(JSON.stringify(denied.body)).not.toContain(RAW_INPUT);isolation.push({scope:'same-org other ordinary member',path,...denied});
    }
    const crossOrg=await requestAs(FULLSTACK_E2E.workflowRunsEmail,FULLSTACK_E2E.workflowRunsPassword,fill(C.getInstance.path,{instanceId}));expect(crossOrg.status).toBe(404);isolation.push({scope:'other synthetic workspace',...crossOrg});
    const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');
    const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});
    await db.connect();let persisted:any;
    try{
      const instance=(await db.query('SELECT id,org_id,agent_id,agent_version_id,initiator_user_id,pinned_skills FROM workflow_instances WHERE org_id=$1 AND id=$2',[FULLSTACK_E2E.orgId,instanceId])).rows[0];
      const member=(await db.query('SELECT org_role FROM org_memberships WHERE org_id=$1 AND user_id=$2',[FULLSTACK_E2E.orgId,FULLSTACK_E2E.guidedResearchUserId])).rows[0];
      expect(member.org_role).not.toBe('admin');expect(instance.initiator_user_id).toBe(FULLSTACK_E2E.guidedResearchUserId);
      const methods=(await db.query(`SELECT DISTINCT p.value->>'stableId' AS stable_id,p.value->>'version' AS semantic_version,v.id AS version_id,v.content_digest FROM workflow_instances i CROSS JOIN LATERAL jsonb_array_elements(i.pinned_skills) p(value) JOIN skill_catalog_entries e ON e.org_id=i.org_id AND e.stable_id=p.value->>'stableId' JOIN skill_versions v ON v.org_id=e.org_id AND v.skill_id=e.skill_id AND v.semantic_label=p.value->>'version' AND v.published WHERE i.org_id=$1 AND i.id=$2 ORDER BY stable_id,version_id`,[FULLSTACK_E2E.orgId,instanceId])).rows;
      expect(methods.length).toBeGreaterThan(0);expect(methods.every((m:any)=>m.semantic_version==='1.0.0'&&/^[a-f0-9]{64}$/.test(m.content_digest))).toBe(true);
      const wallets=(await db.query("SELECT owner_type,owner_id,balance::text FROM credit_wallets WHERE owner_type='user' AND owner_id=$1",[FULLSTACK_E2E.guidedResearchUserId])).rows;
      expect(wallets).toHaveLength(1);expect(Number(wallets[0].balance)).toBeGreaterThan(0);expect(Number(wallets[0].balance)).toBeLessThan(20000);
      const stageOutputs=(await db.query("SELECT stage_id,attempt,output_id,content FROM workflow_stage_outputs WHERE org_id=$1 AND instance_id=$2 AND stage_id=ANY($3)",[FULLSTACK_E2E.orgId,instanceId,['frame','prioritize','draft','revise','kpi','persist']])).rows;
      const byStage=Object.fromEntries(stageOutputs.map((r:any)=>[r.stage_id,r]));
      expect(byStage.draft.content.output.title).toContain('合成草稿');
      expect(byStage.revise.content.output.title).toContain('合成修订');
      expect(byStage.persist.content.prdSelection).toMatchObject({sourceStage:'revise',draftFallback:false,pinnedSkills:[{stableId:'S067',version:'1.0.0'}],semanticSupportVerified:false});
      expect(byStage.persist.content.prdSelection.sources).toHaveLength(5);
      for(const source of byStage.persist.content.prdSelection.sources){
        expect(source.outputId).toBe(byStage[source.stageId].output_id);
        expect(source.pinnedSkills.length).toBeGreaterThan(0);
      }
      expect(byStage.persist.content.approvedContent).toEqual(approvedContent);
      expect(byStage.persist.content.approval.gateId).toBe(approved[3]!.gateId);
      expect(byStage.persist.content.prd.title).toBe(byStage.revise.content.output.title);
      expect(byStage.persist.content.prd.problem.text).toBe(byStage.frame.content.output.problemStatement);
      expect(byStage.persist.content.prd.requirements[0].priority).toBe(byStage.prioritize.content.output.ranking[0].priority);
      expect(byStage.persist.content.prd.metrics).toEqual(byStage.kpi.content.output.kpis);
      persisted={instance,member,methods,wallets,stageOutputs};
    }finally{await db.end();}
    const uniqueMethods=persisted.methods.filter((m:any)=>persisted.methods.filter((other:any)=>other.stable_id===m.stable_id&&other.semantic_version===m.semantic_version).length===1);
    const dependencyVersions=uniqueMethods.map((m:any)=>({stableId:m.stable_id,versionId:m.version_id,semanticVersion:m.semantic_version,digest:m.content_digest,digestKind:'immutable-skill-package-content-digest'}));
    await shot(page,info,'R20-member-PRD-after-isolation-check');
    await info.attach('role-journey-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({roleRef:'D011',originalId:'human/11',agentId:pm!.agentId,agentVersionId:pm!.versionId,businessInput:RAW_INPUT,workflow:{key:KEY,version:2},artifact:output.file,refresh:{verified:true,artifactId:output.file!.artifactId,versionId:output.file!.versionId,contentHash:output.file!.contentHash},upstream:'controlled',actorRole:'ordinary-member',ordinaryMemberBusinessEntryVerified:true,isolationDenialEvidence:isolation,dependencyVersions,exactVersionQualificationEvidence:{allPassed:false,bindings:[]},professionalQualityEvidence:{passed:false,reportRef:null},approved,persisted,modelEvidence:'deterministic loopback declared input echo only, not real model inference or scientific qualification',scope:'Real member UI/API/PG, current workflow_initiator allowSelfApproval policy, legitimate finite synthetic test wallet; controlled model only; no S0671.1 runtime/G3/G5/professional/release claim. Runtime pins store semantics, exact DB candidates recorded; ambiguous candidates never assigned a fabricated versionId.'},null,2))});
  });
  }finally{await memberContext.close();}
});

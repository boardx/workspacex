import {createRequire} from 'node:module';
import {resolve} from 'node:path';
/** W029 business-input browser acceptance; loopback model quality remains unverified. */
import { expect, test } from "@playwright/test";
import { agentRole, workContent, workflowCapabilityGrants, workflowRuntime } from "@repo/contracts";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { prepareOfficialWorkflowAdmin, readWorkflowJourneyApi as readApi, workflowJourneyShot as shot } from "./support/workflow-browser-journey";

const C = workflowRuntime.workflowRuntime;
const KEY = "problem-to-prd";
const RAW_INPUT = "团队反馈白板首次导入流程太复杂，请定义问题与PRD";
const GATES = ["frame_gate", "target_gate", "solution_gate", "prd_gate"] as const;
const fill = (path: string, params: Record<string, string>) => path.replace(/:([A-Za-z]+)/g, (_, key: string) => encodeURIComponent(params[key]!));
test.use({ trace: "on", screenshot: "on" });
test.setTimeout(600_000);

test("D003 W029 formal control: live capability revocation before approved persistence denies effect and survives reload", async ({ page }, info) => {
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
  const directory = agentRole.operations.listAgentDirectory.out.parse(await readApi(page, agentRole.operations.listAgentDirectory.path)).items;
  const pm = directory.find(c => c.avatar?.key === "dh-03-product-manager" && c.catalogSource === "official");
  expect(pm).toBeDefined();
  const runnable = C.listRunnableWorkflows.out.parse(await readApi(page, fill(C.listRunnableWorkflows.path, { agentId: pm!.agentId })));
  const definition = runnable.items.find(w => w.key === KEY);
  expect(definition, "W029 must really be published for this pinned official role").toBeDefined();
  expect(definition!.version).toBe(2);
  expect(definition!.inputSchema.required).toContain("rawInput");
  expect(definition!.inputSchema.properties).toMatchObject({ rawInput: { type: "string", minLength: 1, maxLength: 2000 } });
  let instanceId = "";
  await test.step("AgentDetail WorkflowRunEntry submits a real product problem to W029 v2", async () => {
    await page.goto(`/agent/${pm!.agentId}`);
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
  let revoked: unknown = null;
  const approved: { gateId: string; stageId: string; decidedBy: string | null }[] = [];
  for (const [index, stageId] of GATES.entries()) {
    await test.step(`${stageId}: user approves and confirms the real gate`, async () => {
      await expect.poll(async () => (await projection()).openGate?.stageId, { timeout: 120_000 }).toBe(stageId);
      const before = await projection();
      expect(before).toMatchObject({ status: "awaiting_gate_decision", agentId: pm!.agentId, agentVersionId: pm!.versionId });
      const gate = before.openGate!;
      expect(gate.viewerCanDecide).toBe(true);
      if(stageId==='prd_gate'){
        // A real synthetic-org admin uses the normal UI; permission is removed while the durable gate waits.
        const settings=await page.context().newPage();
        try{
          await settings.goto('/org-admin/workflow-grants');
          await settings.getByTestId('workflow-grants-tab-capability').click();
          await settings.getByTestId('workflow-grant-row-artifact.write').getByTestId('workflow-grant-edit').click();
          await settings.getByTestId('workflow-grant-level-read').check();
          const path=fill(workflowCapabilityGrants.operations.revokeWorkflowCapabilityGrant.path,{capabilityCategory:'artifact.write'});
          const response=settings.waitForResponse(r=>r.request().method()==='DELETE'&&new URL(r.url()).pathname===`/__fullstack_api${path}`);
          await settings.getByTestId('workflow-grant-confirm').click();
          expect((await response).ok()).toBe(true);
          await expect(settings.getByTestId('workflow-grant-dialog')).not.toBeVisible();
          const catalog=workflowCapabilityGrants.operations.listWorkflowCapabilityGrants.out.parse(await readApi(settings,workflowCapabilityGrants.operations.listWorkflowCapabilityGrants.path));
          revoked=catalog;
          expect(catalog.grants.find(g=>g.capabilityCategory==='artifact.write')).toMatchObject({configured:false,sideEffectCap:'read'});
          expect(catalog.audit.some(a=>a.capabilityCategory==='artifact.write'&&a.action==='revoked'&&a.actorId===FULLSTACK_E2E.adminUserId)).toBe(true);
          await shot(settings,info,'R19-01-persist-capability-revoked');
        }finally{await settings.close();}
      }
      const drawer = page.getByTestId("workflow-approval-drawer");
      await expect(drawer).toHaveAttribute("data-gate-id", gate.gateId);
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
      expect(receipt.gate).toMatchObject({ gateId: gate.gateId, stageId, decision: "approved", decidedBy: FULLSTACK_E2E.adminUserId });
      approved.push({ gateId: receipt.gate.gateId, stageId, decidedBy: receipt.gate.decidedBy });
      await expect.poll(async () => (await projection()).stages.find(s => s.stageId === stageId)?.status, { timeout: 120_000 }).toBe("succeeded");
    });
  }
  await test.step('approved gates cannot bypass current permission; no persistence receipt or artifact appears',async()=>{
    await expect.poll(async()=>(await projection()).status,{timeout:120_000}).toBe('blocked_permission');
    const blocked=await projection();
    expect(blocked.reasonCode).toBe('capability_exceeds_side_effect_cap');
    expect(blocked.stages.find(s=>s.stageId==='persist')?.status).toBe('blocked_permission');
    expect(blocked.effects.filter(e=>e.stageId==='persist')).toHaveLength(0);
    expect(approved.map(g=>g.stageId)).toEqual([...GATES]);
    const approvals=C.listMyApprovals.out.parse(await readApi(page,`${C.listMyApprovals.path}?includeDecided=true`)).items.filter(a=>a.instanceId===instanceId);
    expect(approvals).toHaveLength(4);
    expect(approvals.every(a=>a.gate.decision==='approved')).toBe(true);
    const path=fill(workContent.operations.getInstanceOutput.path,{instanceId});
    const output=workContent.operations.getInstanceOutput.out.parse(await readApi(page,path));
    expect(output.file).toBeUndefined();
    await expect(page.getByTestId('workflow-run-panel')).toHaveAttribute('data-status','blocked_permission');
    await shot(page,info,'R19-02-approved-but-persistence-blocked');
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(page.getByTestId('workflow-run-panel')).toHaveAttribute('data-status','blocked_permission');
    expect(await projection()).toEqual(blocked);
    expect(workContent.operations.getInstanceOutput.out.parse(await readApi(page,path))).toEqual(output);
    await shot(page,info,'R19-03-blocked-state-after-reload');
    // Read the actual isolated database after the effect gateway refusal, not a mocked projection.
    const {Client}=createRequire(resolve(process.cwd(),'../api/package.json'))('pg');
    expect(process.env.WORKSPACEX_DB).toMatch(/^wsx_/);expect(process.env.PGHOST).toBe('127.0.0.1');
    const db=new Client({host:process.env.PGHOST,port:Number(process.env.PGPORT),database:process.env.WORKSPACEX_DB,user:process.env.MIGRATION_DB_USER??'postgres',password:process.env.MIGRATION_DB_PASSWORD??'postgres_dev'});
    await db.connect();let persisted:unknown;
    try{
      const receipts=(await db.query("SELECT scope,request_key,status FROM workflow_receipts WHERE org_id=$1 AND scope='effect' AND request_key LIKE $2",[FULLSTACK_E2E.orgId,instanceId+'/persist/%'])).rows;
      const events=(await db.query('SELECT seq,type,stage_id,reason_code,data FROM workflow_events WHERE org_id=$1 AND instance_id=$2 ORDER BY seq',[FULLSTACK_E2E.orgId,instanceId])).rows;
      expect(receipts).toHaveLength(0);
      expect(events.some((e:{type:string;stage_id:string;reason_code:string})=>e.type==='effect_blocked'&&e.stage_id==='persist'&&e.reason_code==='capability_exceeds_side_effect_cap')).toBe(true);
      persisted={receipts,events};
    }finally{await db.end();}
    await info.attach('D003-formal-revocation-control-evidence',{contentType:'application/json',body:Buffer.from(JSON.stringify({roleRef:'D003',workflow:'W029@2',instanceId,agentId:pm!.agentId,agentVersionId:pm!.versionId,approved,revoked,blocked,output,persisted,refreshSameProjection:true,scope:'real product UI/API/PG; synthetic org; four legitimate test-admin decisions, actual capability withdrawal; upstream generation controlled, no Skill G3/G5 or professional/model quality claim'},null,2))});
  });
});

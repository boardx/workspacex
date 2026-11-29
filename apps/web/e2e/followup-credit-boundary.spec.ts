/** Real chat UI and accounting; synthetic upstream. Does not authorize CRM tools. */
import {expect,test} from '@playwright/test';
import {agentRole} from '@repo/contracts';
import {FULLSTACK_E2E as F} from './fullstack-smoke-fixture';
import {prepareOfficialWorkflowAdmin,readWorkflowJourneyApi as read,workflowJourneyShot as shot} from './support/workflow-browser-journey';
import {submitWorkbenchRun} from './support/workbench-run-evidence';
test.setTimeout(300_000);
test('D005 chat follow-up preserves unfunded refusal and displays funded synthetic suggestions',async({page,browser},info)=>{
 await prepareOfficialWorkflowAdmin(page,info);
 const directory=agentRole.operations.listAgentDirectory.out.parse(await read(page,agentRole.operations.listAgentDirectory.path));
 const role=directory.items.find(r=>r.avatar?.key==='dh-05-sales-representative');expect(role).toBeDefined();
 for(const actor of [{email:F.memberEmail,password:F.memberPassword,userId:F.memberUserId,status:402},{email:F.guidedResearchEmail,password:F.password,userId:F.guidedResearchUserId,status:200}]){
  const context=await browser.newContext({baseURL:info.project.use.baseURL});const member=await context.newPage();
  try{
   await member.goto('/login');await member.getByTestId('login-email').fill(actor.email);await member.getByTestId('login-password').fill(actor.password);await member.getByTestId('login-submit').click();await expect(member).toHaveURL(/\/home$/);
   await member.goto('/agent');await member.getByTestId(`agent-card-${role!.agentId}`).click();await member.getByTestId('agent-card-details').getByTestId('agent-card-view-detail').click();await member.getByTestId('agent-detail-start-chat').click();await expect(member.getByTestId('copilotkit-v2-input')).toBeVisible();
   await member.getByTestId('chat-thread-create').click();await member.waitForURL(url=>/^\/chat\/[^/]+$/.test(url.pathname));
   const responsePromise=member.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/followup-suggestions'));
   await member.getByTestId('copilotkit-v2-input').fill('CREDIT_AUDIT_03_R6_仅整理合成Atlas材料，不查询CRM。');
   const run=await submitWorkbenchRun(member);const response=await responsePromise;const body=await response.json();expect(response.status()).toBe(actor.status);
   if(actor.status===402){expect(body).toMatchObject({code:'credit_required',ownerType:'user',ownerId:actor.userId,rechargePath:'/billing?purchase=1'});await expect(member.getByTestId('copilotkit-v2-suggestion-0')).toHaveCount(0);}
   else{expect(body.suggestions).toHaveLength(2);await expect(member.getByTestId('copilotkit-v2-suggestion-0')).toHaveText(body.suggestions[0]);}
   await shot(member,info,`r6-followup-${actor.status}`);
   await info.attach(`r6-followup-${actor.status}`,{contentType:'application/json',body:Buffer.from(JSON.stringify({actor:actor.userId,run,status:response.status(),body,upstream:'synthetic',crmQueried:false},null,2))});
   await member.reload();await expect(member.getByTestId('copilotkit-v2-input')).toBeVisible();
   const stored=await read(member,`/agent-runs/${run.runId}`) as {status:string;resultMessageId:string};expect(stored).toMatchObject({status:'succeeded',resultMessageId:run.resultMessageId});
  }finally{await context.close();}
 }
});

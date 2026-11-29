import {expect,type Browser,type TestInfo} from '@playwright/test';
import {project as P} from '@repo/contracts';
import {FULLSTACK_E2E as F} from '../fullstack-smoke-fixture';
/** Explicit synthetic workshop fixture via the normal facilitator API, never a permission bypass. */
export async function ensureCandidateProjectMember(browser:Browser,info:TestInfo,targetUserId:string=F.memberUserId){
 const context=await browser.newContext({baseURL:info.project.use.baseURL});
 try{
  const page=await context.newPage();await page.goto('/login');await page.getByTestId('login-email').fill(F.email);await page.getByTestId('login-password').fill(F.password);await page.getByTestId('login-submit').click();await expect(page).toHaveURL(/\/home$/);
  const path=P.operations.listProjectMembers.path.replace(':projectId',encodeURIComponent(F.projectId));
  const request=async(method='GET',body?:unknown)=>page.evaluate(async a=>{const r=await fetch('/__fullstack_api'+a.path,{method:a.method,headers:{Authorization:`Bearer ${localStorage.getItem('wsx.sessionToken')}`,'Content-Type':'application/json'},...(a.body?{body:JSON.stringify(a.body)}:{})});return {status:r.status,body:await r.json()};},{path,method,body});
  const before=await request();expect(before.status).toBe(200);const existing=P.operations.listProjectMembers.out.parse(before.body).members;expect(existing).not.toBeNull();
  let assigned:unknown=null;
  if(!existing!.some(m=>m.userId===targetUserId)){const result=await request('POST',{projectId:F.projectId,subject:{kind:'orgUser',ref:targetUserId},projectRole:'member',isHost:false});expect(result.status).toBe(201);assigned=P.operations.addProjectMember.out.parse(result.body);}
  const after=await request();expect(after.status).toBe(200);const member=P.operations.listProjectMembers.out.parse(after.body).members?.find(m=>m.userId===targetUserId);expect(member).toMatchObject({userId:targetUserId,projectRole:'member',isHost:false});
  await info.attach('candidate-synthetic-member-precondition',{contentType:'application/json',body:Buffer.from(JSON.stringify({projectId:F.projectId,facilitator:F.userId,before:existing,assigned,after:member,scope:'existing synthetic org user; normal project facilitator assignment only; ordinary member and non-host; no org admin role/production policy change'},null,2))});
 }finally{await context.close();}
}

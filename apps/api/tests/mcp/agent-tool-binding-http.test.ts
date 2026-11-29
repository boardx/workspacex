import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,beforeEach,expect,it} from 'vitest';
import {ensureDatabase,migrateOnce,seedOrg,addOrgMember,asApp,resetOrgs} from '../support/db';
import {PgDatabase} from '../../src/infrastructure/db/pg-database';
import {appConfig} from '../../src/infrastructure/db/pg-config';
import {createPgMcpServerStore} from '../../src/infrastructure/mcp/pg-mcp-server-store';
import {fingerprint} from '../../src/application/mcp/discover-tools';
import {createPgMcpToolStore} from '../../src/infrastructure/mcp/pg-mcp-tool-store';
import {whitelistEntryGrants} from '../../src/domain/agent/three-layer-permission';
import {requestedBindings} from '../../src/application/agent-tool-bindings/ports';
const org='bindings-'+randomUUID(),other='bindings-other-'+randomUUID(),agent='agent-'+org,tool='mcp:crm-readonly.lookup_account';
let app:Awaited<ReturnType<typeof import('../../src/main')['createApp']>>,db:PgDatabase,base:string;
const headers=(actor='admin')=>({'content-type':'application/json','x-kernel-test-principal':`${actor}:${org}`});
const request=(entries:unknown[],actor='admin',id=agent)=>fetch(`${base}/agents/${id}/tool-whitelist`,{method:'PUT',headers:headers(actor),body:JSON.stringify({agentId:id,entries})});
const selected=[{toolFullName:tool,requested:true}];
async function state(){return asApp(org,async c=>({agent:(await c.query('SELECT tool_whitelist,updated_at FROM agents WHERE org_id=$1 AND id=$2',[org,agent])).rows[0],audit:(await c.query("SELECT type,actor_id,target_id,detail FROM provenance_events WHERE org_id=$1 AND detail->>'action'='tool-bindings-requested'",[org])).rows}));}
beforeAll(async()=>{await ensureDatabase();await migrateOnce();Object.assign(process.env,{KERNEL_ALLOW_TEST_PRINCIPAL:'1',KERNEL_QUIET:'1',KERNEL_AGENT_RUN_AUTOSTART:'0'});db=new PgDatabase(appConfig());app=await(await import('../../src/main')).createApp();await app.listen(0,'127.0.0.1');base=await app.getUrl();},180_000);
beforeEach(async()=>{
 await resetOrgs(org,other);await seedOrg({orgId:org,projectId:'p-'+org});await seedOrg({orgId:other,projectId:'p-'+other});
 for(const [id,role] of [['admin','admin'],['reviewer','admin'],['member','consultant']] as const)await addOrgMember(org,id,role,null);
 await asApp(other,c=>c.query("INSERT INTO agents(id,org_id,stable_name,name,status,creator_id,created_at,updated_at) VALUES('foreign-agent',$1,'foreign','Foreign synthetic agent','enabled','foreign-admin',now(),now())",[other]));
 await createPgMcpServerStore(db).upsertDiscovered({orgId:other,serverId:'mcp-other',endpoint:'https://allowed.example/other',registeredByActorId:'foreign-admin',toolCount:1,discoveredAt:new Date().toISOString(),initialStatus:{reviewStatus:'待安全评审',connectionStatus:'已隔离'},sealedCredential:null});
 await createPgMcpToolStore(db,other).replace('mcp-other',[{fullName:'mcp:other.private',serverId:'mcp-other',signature:'private()',schemaFingerprint:'foreign',sideEffect:'只读',authScope:'未开放'}]);
 await asApp(org,c=>c.query("INSERT INTO agents(id,org_id,stable_name,name,status,creator_id,created_at,updated_at) VALUES($1,$2,'binding-fixture','Synthetic binding','enabled','admin',now(),now())",[agent,org]));
 await createPgMcpServerStore(db).upsertDiscovered({orgId:org,serverId:'mcp-crm-readonly',endpoint:'https://allowed.example/mcp',registeredByActorId:'admin',toolCount:1,discoveredAt:new Date().toISOString(),initialStatus:{reviewStatus:'待安全评审',connectionStatus:'已隔离'},sealedCredential:null});
 const bindingTool={fullName:tool,serverId:'mcp-crm-readonly',signature:'lookup_account(accountRef:string)',schemaFingerprint:'sha256:binding-schema',sideEffect:'只读' as const,authScope:'未开放' as const,description:'Synthetic account lookup',inputSchema:{type:'object',properties:{accountRef:{type:'string'}},required:['accountRef'],additionalProperties:false},outputSchema:{type:'object',properties:{accounts:{type:'array',items:{type:'object'}}},required:['accounts'],additionalProperties:false}};
 bindingTool.schemaFingerprint=fingerprint(bindingTool.signature,bindingTool.sideEffect,{description:bindingTool.description,inputSchema:bindingTool.inputSchema,outputSchema:bindingTool.outputSchema});
 await createPgMcpToolStore(db,org).replace('mcp-crm-readonly',[bindingTool]);
 // Existing normal review service, separate synthetic reviewer and narrowest callable scope.
 const reviewed=await fetch(`${base}/mcp-servers/mcp-crm-readonly/review`,{method:'POST',headers:headers('reviewer'),body:JSON.stringify({serverId:'mcp-crm-readonly',verdict:'放行',reason:'Isolated read-only configuration fixture',authScope:'需人工确认每次',grantedToolIds:[tool]})});expect(reviewed.status,await reviewed.text()).toBe(200);
});
afterAll(async()=>{await app?.close();await db?.close();await resetOrgs(org,other);});
it('administrator saves only a pending request, no signatures or effective tool permission',async()=>{
 const response=await request(selected);expect(response.status).toBe(200);const body=await response.json();expect(body).toEqual({entries:[{toolFullName:tool,state:'越权申请待确认',elevationDecision:null}],elevationRequests:1});expect(whitelistEntryGrants(body.entries[0])).toBe(false);
 const persisted=await state();expect(persisted.agent.tool_whitelist).toEqual(body.entries);expect(persisted.audit).toHaveLength(1);expect(persisted.audit[0]).toMatchObject({type:'capability-updated',actor_id:'admin',target_id:agent,detail:{effectiveAuthorizationIssued:false}});
 const reloaded=await fetch(`${base}/agents/${agent}`,{headers:headers()});expect(reloaded.status).toBe(200);expect(await reloaded.json()).toMatchObject({toolWhitelist:body.entries});
});
it('ordinary member cannot list candidate tools, probe missing agents or change configuration',async()=>{
 const before=await state();expect((await fetch(`${base}/mcp-tools`,{headers:headers('member')})).status).toBe(403);expect((await request(selected,'member')).status).toBe(403);expect((await request(selected,'member','missing')).status).toBe(403);expect(await state()).toEqual(before);
});
it('idempotent save leaves the audit and updated_at unchanged',async()=>{expect((await request(selected)).status).toBe(200);const before=await state();expect((await request(selected)).status).toBe(200);expect(await state()).toEqual(before);});
it('unknown/cross-tenant names and agents cannot be bound',async()=>{
 const before=await state();expect((await request([{toolFullName:'mcp:other.private',requested:true}])).status).toBe(409);expect((await request(selected,'admin','foreign-agent')).status).toBe(404);expect(await state()).toEqual(before);
});
it('changed schema and isolated server fail atomically without overwriting existing requests',async()=>{
 expect((await request(selected)).status).toBe(200);const before=await state();
 await asApp(org,c=>c.query("UPDATE mcp_tools SET schema_fingerprint='changed' WHERE org_id=$1",[org]));expect((await request(selected)).status).toBe(409);expect(await state()).toEqual(before);
 await asApp(org,c=>c.query("UPDATE mcp_servers SET connection_status='已隔离' WHERE org_id=$1",[org]));const response=await request(selected);expect(response.status).toBe(409);expect(await response.json()).toMatchObject({reasonCode:'MCP_SERVER_ISOLATED'});expect(await state()).toEqual(before);
});
it('client cannot supply approval states or signatures',async()=>{const before=await state();expect((await request([{...selected[0],state:'已准',elevationDecision:{verdict:'准',securityReviewerSig:'forged',orgAdminSig:'forged'}}])).status).toBe(400);expect(await state()).toEqual(before);});
it('candidate filtering is tenant-bound and newly requested names cannot inherit another decision',async()=>{
 const response=await fetch(`${base}/mcp-tools?serverId=mcp-crm-readonly&sideEffect=${encodeURIComponent('只读')}`,{headers:headers()});expect(response.status).toBe(200);expect((await response.json()).map((t:{fullName:string})=>t.fullName)).toEqual([tool]);
 const foreign=await fetch(`${base}/mcp-tools?serverId=mcp-other`,{headers:headers()});expect(foreign.status).toBe(200);expect(await foreign.json()).toEqual([]);
 const pending=requestedBindings([tool],[{toolFullName:'mcp:other.old',state:'已准',elevationDecision:{verdict:'准',reason:'old',securityReviewerSig:'s',orgAdminSig:'a'}}]);expect(pending.entries[0]).toMatchObject({state:'越权申请待确认',elevationDecision:null});
 const half=requestedBindings([tool],[{toolFullName:tool,state:'已准',elevationDecision:{verdict:'准',reason:'incomplete',securityReviewerSig:'s',orgAdminSig:null}}]);expect(half.elevationRequests).toBe(1);expect(whitelistEntryGrants(half.entries[0]!)).toBe(false);
});
const decide=(actor:string,role:'securityReviewer'|'orgAdmin',verdict:'准'|'否'='准',actorId=actor,id=agent)=>fetch(`${base}/agents/${id}/elevation-requests/decide`,{method:'POST',headers:headers(actor),body:JSON.stringify({agentId:id,toolFullName:tool,verdict,reason:'Synthetic independent review',signature:{role,actorId}})});
async function assign(actor:string,reviewerFunction:'security-reviewer'|'methodology-reviewer'){
 const r=await fetch(`${base}/organizations/${org}/members/${actor}/skill-reviewer-function`,{method:'POST',headers:headers(),body:JSON.stringify({orgId:org,userId:actor,reviewerFunction})});expect(r.status,await r.text()).toBe(201);
}
async function reviewAudits(){return asApp(org,async c=>(await c.query("SELECT actor_id,detail FROM provenance_events WHERE org_id=$1 AND target_id=$2 AND detail->>'action'='tool-binding-reviewed' ORDER BY at",[org,agent])).rows);}
it('normal assigned security reviewer and independent administrator persist both signatures; one signature never grants',async()=>{
 expect((await request(selected)).status).toBe(200);await assign('member','security-reviewer');
 const first=await decide('member','securityReviewer');expect(first.status).toBe(200);expect(await first.json()).toMatchObject({securityReviewerSig:'member',orgAdminSig:null,effective:false});expect(whitelistEntryGrants((await state()).agent.tool_whitelist[0])).toBe(false);
 const second=await decide('reviewer','orgAdmin');expect(second.status).toBe(200);expect(await second.json()).toMatchObject({securityReviewerSig:'member',orgAdminSig:'reviewer',effective:true});expect(whitelistEntryGrants((await state()).agent.tool_whitelist[0])).toBe(true);
 expect(await reviewAudits()).toMatchObject([{actor_id:'member',detail:{effective:false,requesterId:'admin'}},{actor_id:'reviewer',detail:{effective:true,requesterId:'admin'}}]);
 const read=await fetch(`${base}/agents/${agent}`,{headers:headers('member')});expect(read.status).toBe(200);expect(await read.json()).toMatchObject({toolWhitelist:[{state:'已准',elevationDecision:{securityReviewerSig:'member',orgAdminSig:'reviewer'}}]});
});
it('unassigned, wrong-duty, forged identity and request self-review are rejected without mutation',async()=>{
 await request(selected);const before=await state();expect((await decide('member','securityReviewer')).status).toBe(403);await assign('member','methodology-reviewer');expect((await decide('member','securityReviewer')).status).toBe(403);expect((await decide('reviewer','orgAdmin','准','admin')).status).toBe(403);expect((await decide('admin','orgAdmin')).status).toBe(403);expect(await state()).toEqual(before);expect(await reviewAudits()).toEqual([]);
});
it('changing duties cannot let a natural person fill both signing slots',async()=>{
 await request(selected);await assign('reviewer','security-reviewer');expect((await decide('reviewer','securityReviewer')).status).toBe(200);
 const revoke=await fetch(`${base}/organizations/${org}/members/reviewer/skill-reviewer-function/revoke`,{method:'POST',headers:headers(),body:JSON.stringify({orgId:org,userId:'reviewer'})});expect(revoke.status).toBe(201);
 const before=await state();const r=await decide('reviewer','orgAdmin');expect(r.status).toBe(403);expect(await r.json()).toMatchObject({reasonCode:'SELF_REVIEW_FORBIDDEN'});expect(await state()).toEqual(before);expect(await reviewAudits()).toHaveLength(1);
});
it('a different admin resaving an existing request cannot change its original requester',async()=>{
 await request(selected);await request(selected,'reviewer');const before=await state();expect((await decide('admin','orgAdmin')).status).toBe(403);expect(await state()).toEqual(before);
});
it('independent refusal is final, and a changed schema cannot receive a second signature',async()=>{
 await request(selected);await assign('member','security-reviewer');expect((await decide('member','securityReviewer','否')).status).toBe(200);expect((await state()).agent.tool_whitelist[0].state).toBe('已否');expect((await decide('reviewer','orgAdmin')).status).toBe(409);
 await request([]);await request(selected);expect((await decide('member','securityReviewer')).status).toBe(200);const before=await state();await asApp(org,c=>c.query("UPDATE mcp_tools SET schema_fingerprint='new-schema' WHERE org_id=$1",[org]));const r=await decide('reviewer','orgAdmin');expect(r.status).toBe(409);expect(await r.json()).toMatchObject({reasonCode:'TOOL_SIGNATURE_CHANGED'});expect(await state()).toEqual(before);
});
it('review cannot probe cross-tenant agents or approve entries lacking a genuine request receipt',async()=>{
 expect((await decide('reviewer','orgAdmin','准','reviewer','foreign-agent')).status).toBe(404);
 await asApp(org,c=>c.query('UPDATE agents SET tool_whitelist=$3::jsonb WHERE org_id=$1 AND id=$2',[org,agent,JSON.stringify([{toolFullName:tool,state:'越权申请待确认',elevationDecision:null}])]));const before=await state();const r=await decide('reviewer','orgAdmin');expect(r.status).toBe(409);expect(await r.json()).toMatchObject({reasonCode:'REQUEST_NOT_FOUND'});expect(await state()).toEqual(before);
});
it('a revoked first signer cannot be carried into an effective second signature',async()=>{
 await request(selected);await assign('member','security-reviewer');expect((await decide('member','securityReviewer')).status).toBe(200);
 const revoke=await fetch(`${base}/organizations/${org}/members/member/skill-reviewer-function/revoke`,{method:'POST',headers:headers(),body:JSON.stringify({orgId:org,userId:'member'})});expect(revoke.status).toBe(201);
 const before=await state();const r=await decide('reviewer','orgAdmin');expect(r.status).toBe(403);expect(await r.json()).toMatchObject({reasonCode:'WRONG_REVIEW_FUNCTION'});expect(await state()).toEqual(before);
});

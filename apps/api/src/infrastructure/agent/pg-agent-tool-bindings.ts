import type {z} from 'zod';
import {decideElevationRequest} from '../../domain/agent/elevation-review';
import {whitelistEntryGrants} from '../../domain/agent/three-layer-permission';
import {randomUUID} from 'node:crypto';
import {agentRuntime as C} from '@repo/contracts';
import type {DatabasePort,TenantSession} from '../../application/ports/database.port';
import {ToolBindingError,requestedBindings,type AgentToolBindings,type BindingInput} from '../../application/agent-tool-bindings/ports';
import {guard,discloseDecided,isDisclosed} from '../../application/security/permission-filter';
import {canMutateCapabilities} from '../../domain/identity/capability-listing';
import type {PermissionDecision} from '../../domain/identity/permission-decision';
import type {OrgRole} from '../../domain/identity/roles';
import {toOrgId} from '../../domain/org-id';
import {toContractTool,type ToolRow} from '../mcp/pg-mcp-tool-store';
const columns='t.full_name,t.server_id,t.signature,t.schema_fingerprint,t.side_effect,t.auth_scope,t.description,t.input_schema,t.output_schema';
export class PgAgentToolBindings implements AgentToolBindings {
 constructor(private readonly db:DatabasePort){}
 private async admin(s:TenantSession,orgId:string,actorId:string):Promise<PermissionDecision>{
  const row=(await s.query<{org_role:OrgRole}>('SELECT org_role FROM org_memberships WHERE org_id=$1 AND user_id=$2 FOR SHARE',[orgId,actorId])).rows[0];
  const role=row?.org_role??null,allowed=canMutateCapabilities(role);
  const decision:PermissionDecision={allowed,decisionId:randomUUID(),orgLayer:{role,teamId:null,passed:allowed},projectLayer:null,scopeLayer:{scope:'org-wide',passed:allowed},reasonCode:allowed?null:'NO_ORG_MEMBERSHIP'};
  if(!allowed)throw new ToolBindingError('ROLE_INSUFFICIENT');
  return decision;
 }
 async listTools(orgId:string,actorId:string,filter:{serverId:string|null;sideEffect:string|null}){
  return this.db.withTenant(toOrgId(orgId),async s=>{
   const decision=await this.admin(s,orgId,actorId);
   const rows=await s.query<ToolRow>(`SELECT ${columns} FROM mcp_tools t WHERE t.org_id=$1 AND ($2::text IS NULL OR t.server_id=$2) AND ($3::text IS NULL OR t.side_effect=$3) ORDER BY t.full_name`,[orgId,filter.serverId,filter.sideEffect]);
   const disclosed=discloseDecided(guard({kind:'organization',id:orgId},C.operations.listMcpTools.out.parse(rows.rows.map(toContractTool))),decision);
   if(!isDisclosed(disclosed))throw new ToolBindingError('ROLE_INSUFFICIENT');
   return disclosed.payload;
  });
 }
 async decide(orgId:string,actorId:string,input:z.infer<typeof C.operations.decideElevationRequest.in>){
  return this.db.withTenant(toOrgId(orgId),async s=>{
   // Resolve actual duties under locks; never trust the submitted signing slot/identity.
   const member=(await s.query<{org_role:OrgRole}>('SELECT org_role FROM org_memberships WHERE org_id=$1 AND user_id=$2 FOR SHARE',[orgId,actorId])).rows[0];
   if(!member)throw new ToolBindingError('ROLE_INSUFFICIENT');
   const assignment=(await s.query<{reviewer_function:string}>('SELECT reviewer_function FROM skill_reviewer_functions WHERE org_id=$1 AND principal_id=$2 FOR SHARE',[orgId,actorId])).rows[0];
   const actorFunction=assignment?.reviewer_function==='security-reviewer'?'securityReviewer':assignment?.reviewer_function==='methodology-reviewer'?'methodologyReviewer':canMutateCapabilities(member.org_role)?'orgAdmin':null;
   if(!actorFunction||actorFunction==='methodologyReviewer'||actorFunction!==input.signature.role)throw new ToolBindingError('WRONG_REVIEW_FUNCTION');
   if(input.signature.actorId!==actorId)throw new ToolBindingError('SIGNATURE_ACTOR_MISMATCH');
   if(!input.reason.trim())throw new ToolBindingError('REVIEW_REASON_REQUIRED');
   const agent=(await s.query<{tool_whitelist:unknown}>('SELECT tool_whitelist FROM agents WHERE org_id=$1 AND id=$2 FOR UPDATE',[orgId,input.agentId])).rows[0];
   if(!agent)throw new ToolBindingError('AGENT_NOT_FOUND');
   const entries=C.operations.setToolWhitelist.out.shape.entries.parse(agent.tool_whitelist??[]);
   const entry=entries.find(e=>e.toolFullName===input.toolFullName);if(!entry)throw new ToolBindingError('REQUEST_NOT_FOUND');
   // Bind the requester to the event that ADDED this name, not a subsequent save
   // by a different administrator. Removed/re-added names have a new request origin.
   const origin=(await s.query<{actor_id:string}>(`SELECT actor_id FROM provenance_events WHERE org_id=$1 AND target_id=$2 AND detail->>'action'='tool-bindings-requested' AND EXISTS (SELECT 1 FROM jsonb_array_elements(detail->'after') e WHERE e->>'toolFullName'=$3) AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(detail->'before') e WHERE e->>'toolFullName'=$3) ORDER BY at DESC,id DESC LIMIT 1`,[orgId,input.agentId,input.toolFullName])).rows[0];
   if(!origin)throw new ToolBindingError('REQUEST_NOT_FOUND');
   if(actorId===origin.actor_id)throw new ToolBindingError('SELF_REVIEW_FORBIDDEN');
   const opposite=input.signature.role==='orgAdmin'?entry.elevationDecision?.securityReviewerSig:entry.elevationDecision?.orgAdminSig;
   if(opposite===actorId)throw new ToolBindingError('SELF_REVIEW_FORBIDDEN');
   if(opposite){
    const priorMember=(await s.query<{org_role:OrgRole}>('SELECT org_role FROM org_memberships WHERE org_id=$1 AND user_id=$2 FOR SHARE',[orgId,opposite])).rows[0];
    const priorDuty=(await s.query<{reviewer_function:string}>('SELECT reviewer_function FROM skill_reviewer_functions WHERE org_id=$1 AND principal_id=$2 FOR SHARE',[orgId,opposite])).rows[0];
    const stillEligible=!!priorMember&&(input.signature.role==='orgAdmin'?priorDuty?.reviewer_function==='security-reviewer':!priorDuty&&canMutateCapabilities(priorMember.org_role));
    if(!stillEligible)throw new ToolBindingError('WRONG_REVIEW_FUNCTION');
   }
   // A live matching reviewed schema is required even for the second signature.
   const tool=(await s.query<{schema_fingerprint:string;connection_status:string;review_status:string;tools:unknown}>(`SELECT t.schema_fingerprint,m.connection_status,m.review_status,r.tools FROM mcp_tools t JOIN mcp_servers m ON m.org_id=t.org_id AND m.server_id=t.server_id LEFT JOIN mcp_review_snapshots r ON r.org_id=m.org_id AND r.review_id=m.current_review_id WHERE t.org_id=$1 AND t.full_name=$2 FOR SHARE OF t,m`,[orgId,input.toolFullName])).rows[0];
   if(!tool)throw new ToolBindingError('TOOL_SIGNATURE_CHANGED');
   if(!['已连接','限流中'].includes(tool.connection_status)||!['已放行','有条件放行'].includes(tool.review_status))throw new ToolBindingError('MCP_SERVER_ISOLATED');
   const reviewed=C.operations.listMcpTools.out.safeParse(tool.tools);
   if(!reviewed.success||!reviewed.data.some(t=>t.fullName===input.toolFullName&&t.schemaFingerprint===tool.schema_fingerprint))throw new ToolBindingError('TOOL_SIGNATURE_CHANGED');
   if(entry.state!=='越权申请待确认')throw new ToolBindingError('REQUEST_STATE_CONFLICT');
   const result=decideElevationRequest(entry,origin.actor_id,{toolFullName:input.toolFullName,actorId,actorFunction,signatureRole:input.signature.role,verdict:input.verdict,reason:input.reason});
   if(!result.ok)throw new ToolBindingError(result.reason);
   const next=result.entry;const updated=entries.map(e=>e===entry?next:e);
   await s.query('UPDATE agents SET tool_whitelist=$3::jsonb,updated_at=now() WHERE org_id=$1 AND id=$2',[orgId,input.agentId,JSON.stringify(updated)]);
   await s.query("INSERT INTO provenance_events(id,org_id,type,actor_id,at,target_kind,target_id,detail) VALUES($1,$2,'capability-updated',$3,now(),'capability',$4,$5::jsonb)",[randomUUID(),orgId,actorId,input.agentId,JSON.stringify({action:'tool-binding-reviewed',toolFullName:input.toolFullName,requesterId:origin.actor_id,signingRole:actorFunction,schemaFingerprint:tool.schema_fingerprint,before:entry,after:next,effective:whitelistEntryGrants(next)})]);
   const payload=C.operations.decideElevationRequest.out.parse({toolFullName:next.toolFullName,verdict:next.elevationDecision!.verdict,securityReviewerSig:next.elevationDecision!.securityReviewerSig,orgAdminSig:next.elevationDecision!.orgAdminSig,effective:whitelistEntryGrants(next)});
   const decision:PermissionDecision={allowed:true,decisionId:randomUUID(),orgLayer:{role:member.org_role,teamId:null,passed:true},projectLayer:null,scopeLayer:{scope:'org-wide',passed:true},reasonCode:null};
   const disclosed=discloseDecided(guard({kind:'capability',id:input.agentId},payload),decision);
   if(!isDisclosed(disclosed))throw new ToolBindingError('ROLE_INSUFFICIENT');return disclosed.payload;
  });
 }
 async request(orgId:string,actorId:string,input:BindingInput){
  return this.db.withTenant(toOrgId(orgId),async s=>{
   // Authorize before looking up agent/tool facts, in the same locked transaction.
   const decision=await this.admin(s,orgId,actorId);
   const agent=(await s.query<{tool_whitelist:unknown}>('SELECT tool_whitelist FROM agents WHERE org_id=$1 AND id=$2 FOR UPDATE',[orgId,input.agentId])).rows[0];
   if(!agent)throw new ToolBindingError('AGENT_NOT_FOUND');
   const names=[...new Set(input.entries.map(e=>e.toolFullName))].sort();
   if(names.length){
    const tools=await s.query<{full_name:string;schema_fingerprint:string;connection_status:string;review_status:string;tools:unknown}>(`SELECT t.full_name,t.schema_fingerprint,m.connection_status,m.review_status,r.tools FROM mcp_tools t JOIN mcp_servers m ON m.org_id=t.org_id AND m.server_id=t.server_id LEFT JOIN mcp_review_snapshots r ON r.org_id=m.org_id AND r.review_id=m.current_review_id WHERE t.org_id=$1 AND t.full_name=ANY($2::text[]) FOR SHARE OF t,m`,[orgId,names]);
    if(tools.rows.length!==names.length)throw new ToolBindingError('TOOL_SIGNATURE_CHANGED');
    for(const tool of tools.rows){
     if(!['已连接','限流中'].includes(tool.connection_status)||!['已放行','有条件放行'].includes(tool.review_status))throw new ToolBindingError('MCP_SERVER_ISOLATED');
     const approved=C.operations.listMcpTools.out.safeParse(tool.tools);
     if(!approved.success||!approved.data.some(t=>t.fullName===tool.full_name&&t.schemaFingerprint===tool.schema_fingerprint))throw new ToolBindingError('TOOL_SIGNATURE_CHANGED');
    }
   }
   const existing=C.operations.setToolWhitelist.out.shape.entries.parse(agent.tool_whitelist??[]);
   const result=requestedBindings(names,existing);
   if(JSON.stringify(existing)!==JSON.stringify(result.entries)){
    await s.query('UPDATE agents SET tool_whitelist=$3::jsonb,updated_at=now() WHERE org_id=$1 AND id=$2',[orgId,input.agentId,JSON.stringify(result.entries)]);
    await s.query("INSERT INTO provenance_events(id,org_id,type,actor_id,at,target_kind,target_id,detail) VALUES($1,$2,'capability-updated',$3,now(),'capability',$4,$5::jsonb)",[randomUUID(),orgId,actorId,input.agentId,JSON.stringify({action:'tool-bindings-requested',before:existing,after:result.entries,effectiveAuthorizationIssued:false})]);
   }
   const disclosed=discloseDecided(guard({kind:'capability',id:input.agentId},result),decision);
   if(!isDisclosed(disclosed))throw new ToolBindingError('ROLE_INSUFFICIENT');
   return disclosed.payload;
  });
 }
}

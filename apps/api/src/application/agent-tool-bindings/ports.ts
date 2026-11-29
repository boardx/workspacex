import type {z} from 'zod';
import {agentRuntime as C} from '@repo/contracts';
import {whitelistEntryGrants} from '../../domain/agent/three-layer-permission';
export const AGENT_TOOL_BINDINGS=Symbol('AgentToolBindings');
export type BindingEntry=z.infer<typeof C.ToolWhitelistEntry>;
export type BindingInput=z.infer<typeof C.operations.setToolWhitelist.in>;
export type BindingResult=z.infer<typeof C.operations.setToolWhitelist.out>;
export interface AgentToolBindings {
 listTools(orgId:string,actorId:string,filter:{serverId:string|null;sideEffect:string|null}):Promise<z.infer<typeof C.operations.listMcpTools.out>>;
 decide(orgId:string,actorId:string,input:z.infer<typeof C.operations.decideElevationRequest.in>):Promise<z.infer<typeof C.operations.decideElevationRequest.out>>;
 request(orgId:string,actorId:string,input:BindingInput):Promise<BindingResult>;
}
export class ToolBindingError extends Error {
 constructor(readonly code:'ROLE_INSUFFICIENT'|'AGENT_NOT_FOUND'|'MCP_SERVER_ISOLATED'|'TOOL_SIGNATURE_CHANGED'|'WRONG_REVIEW_FUNCTION'|'SELF_REVIEW_FORBIDDEN'|'REVIEW_REASON_REQUIRED'|'SIGNATURE_ACTOR_MISMATCH'|'REQUEST_NOT_FOUND'|'REQUEST_STATE_CONFLICT'){super(code);}
}
/** Configuration requests are not permission issuance. Preserve existing decisions;
 * new names always await the existing review/countersignature process. */
export function requestedBindings(names:readonly string[],existing:readonly BindingEntry[]):BindingResult{
 const entries=[...new Set(names)].sort().map(toolFullName=>existing.find(e=>e.toolFullName===toolFullName)??{toolFullName,state:'越权申请待确认' as const,elevationDecision:null});
 return {entries,elevationRequests:entries.filter(e=>e.state!=='已否'&&!whitelistEntryGrants(e)).length};
}

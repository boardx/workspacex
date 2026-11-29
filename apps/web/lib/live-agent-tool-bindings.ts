import {agentRuntime as C} from '@repo/contracts';
import type {z} from 'zod';
import {apiRequest} from './api-client';
export type ToolBindingResult=z.infer<typeof C.operations.setToolWhitelist.out>;
export type BindingTool=z.infer<typeof C.operations.listMcpTools.out>[number];
export async function listBindingTools():Promise<BindingTool[]>{return C.operations.listMcpTools.out.parse(await apiRequest(C.operations.listMcpTools.path));}
export async function requestToolBindings(agentId:string,names:readonly string[]):Promise<ToolBindingResult>{
 const body=C.operations.setToolWhitelist.in.parse({agentId,entries:names.map(toolFullName=>({toolFullName,requested:true}))});
 return C.operations.setToolWhitelist.out.parse(await apiRequest(C.operations.setToolWhitelist.path.replace(':agentId',encodeURIComponent(agentId)),{method:'PUT',body}));
}
export async function decideToolBinding(input:z.infer<typeof C.operations.decideElevationRequest.in>){
 const body=C.operations.decideElevationRequest.in.parse(input);
 return C.operations.decideElevationRequest.out.parse(await apiRequest(C.operations.decideElevationRequest.path.replace(':agentId',encodeURIComponent(input.agentId)),{method:'POST',body}));
}

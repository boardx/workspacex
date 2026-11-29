import {Body,BadRequestException,ConflictException,Controller,ForbiddenException,Get,HttpCode,Inject,NotFoundException,Param,Post,Put,Query} from '@nestjs/common';
import {agentRuntime as C} from '@repo/contracts';
import {AGENT_TOOL_BINDINGS,ToolBindingError,type AgentToolBindings} from '../../application/agent-tool-bindings/ports';
import {assertPrincipal,type Principal} from '../../domain/principal';
import {CurrentPrincipal} from '../current-principal.decorator';
import {ZodBodyPipe} from '../pipes/zod-body.pipe';
type Input=ReturnType<typeof C.operations.setToolWhitelist.in.parse>;
@Controller()
export class AgentToolBindingsController {
 constructor(@Inject(AGENT_TOOL_BINDINGS) private readonly bindings:AgentToolBindings){}
 private fail(e:unknown):never{
  if(!(e instanceof ToolBindingError))throw e;
  if(['ROLE_INSUFFICIENT','WRONG_REVIEW_FUNCTION','SELF_REVIEW_FORBIDDEN','SIGNATURE_ACTOR_MISMATCH'].includes(e.code))throw new ForbiddenException({reasonCode:e.code});
  if(e.code==='AGENT_NOT_FOUND')throw new NotFoundException({reasonCode:e.code});
  throw new ConflictException({reasonCode:e.code});
 }
 @Get(C.operations.listMcpTools.path)
 async tools(@CurrentPrincipal() p:Principal,@Query() query:{serverId?:string;sideEffect?:string}){
  assertPrincipal(p);const parsed=C.operations.listMcpTools.in.safeParse({serverId:query.serverId??null,sideEffect:query.sideEffect??null});
  if(!parsed.success)throw new BadRequestException('invalid_tool_filter');
  try{return await this.bindings.listTools(p.orgId,p.userId,parsed.data);}catch(e){return this.fail(e);}
 }
 @Post(C.operations.decideElevationRequest.path) @HttpCode(200)
 async decide(@CurrentPrincipal() p:Principal,@Param('agentId') id:string,@Body(new ZodBodyPipe(C.operations.decideElevationRequest.in)) body:ReturnType<typeof C.operations.decideElevationRequest.in.parse>){
  assertPrincipal(p);if(id!==body.agentId)throw new BadRequestException('agent_id_mismatch');
  try{return C.operations.decideElevationRequest.out.parse(await this.bindings.decide(p.orgId,p.userId,body));}catch(e){return this.fail(e);}
 }
 @Put(C.operations.setToolWhitelist.path)
 async request(@CurrentPrincipal() p:Principal,@Param('agentId') id:string,@Body(new ZodBodyPipe(C.operations.setToolWhitelist.in)) body:Input){
  assertPrincipal(p);if(id!==body.agentId)throw new BadRequestException('agent_id_mismatch');
  try{return C.operations.setToolWhitelist.out.parse(await this.bindings.request(p.orgId,p.userId,body));}catch(e){return this.fail(e);}
 }
}

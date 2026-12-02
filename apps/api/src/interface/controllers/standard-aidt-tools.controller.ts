import {CreditConsumptionError} from "../../application/billing/credit-consumption";
import {timingSafeEqual} from 'node:crypto';
import {Body,Controller,Headers,HttpCode,Inject,Param,Post,BadRequestException,UnauthorizedException,ForbiddenException,ServiceUnavailableException} from '@nestjs/common';
import {StandardAidtInvocation} from '@repo/contracts/standard-aidt-tool';
import {STANDARD_AIDT_SERVICE,StandardAidtService} from '../../application/agent-run/standard-aidt-tool';
import {TOOL_EXECUTION_AUTHORITY,type ToolExecutionAuthority} from '../../application/agent-run/tool-execution-authority';
import {AGENT_RUN_STORE,type AgentRunStore} from '../../application/agent-run/ports';
import {IDENTITY_REPOSITORY,DECISION_ID_FACTORY,type IdentityRepository,type DecisionIdFactory} from '../../application/identity/ports';
import {CHAT_REPOSITORY,type ChatRepository} from '../../application/chat/ports';
import {resolveVisibility} from '../../application/chat/resolve-visibility';
import {toOrgId} from '../../domain/org-id';
import {Public} from '../public.decorator';
@Controller()
export class StandardAidtToolsController {
 constructor(@Inject(STANDARD_AIDT_SERVICE) private service:StandardAidtService,
 @Inject(TOOL_EXECUTION_AUTHORITY) private authority:ToolExecutionAuthority,@Inject(AGENT_RUN_STORE) private runs:AgentRunStore,
 @Inject(IDENTITY_REPOSITORY) private identity:IdentityRepository,@Inject(DECISION_ID_FACTORY) private decisions:DecisionIdFactory,
 @Inject(CHAT_REPOSITORY) private chat:ChatRepository){}
 @Public() @Post('/internal/agent-runs/:runId/standard-aidt/invoke') @HttpCode(200)
 async invoke(@Headers('x-deep-agent-internal-key') key:string|undefined,@Param('runId') runId:string,@Body() body:unknown){
  const expected=Buffer.from(process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY??''),actual=Buffer.from(key??'');
  if(!expected.length||expected.length!==actual.length||!timingSafeEqual(expected,actual))throw new UnauthorizedException();
  const parsed=StandardAidtInvocation.safeParse(body);if(!parsed.success)throw new BadRequestException('standard_aidt_invalid_or_unsupported_input');
  const input=parsed.data,orgId=toOrgId(input.orgId);
  const decision=await this.authority.check({...input,orgId,parentRunId:runId});if(!decision.allowed)throw new ForbiddenException('standard_aidt_denied');
  if(!this.runs.findRequesterUserId)throw new ServiceUnavailableException('standard_aidt_unavailable_or_refused');
  const userId=await this.runs.findRequesterUserId(orgId,runId),locator=await this.runs.findLocator(orgId,runId);
  if(!userId||!locator)throw new ForbiddenException('standard_aidt_denied');
  const visible=await resolveVisibility({repo:this.identity,ids:this.decisions,chat:this.chat},{orgId,userId,...locator});
  if(visible.kind!=='allow')throw new ForbiddenException('standard_aidt_denied');
  try{return await this.service.transition(orgId,runId,input.toolArgs);}
  catch(error){if(error instanceof CreditConsumptionError)throw error;throw new ServiceUnavailableException('standard_aidt_unavailable_or_refused');}
 }
}

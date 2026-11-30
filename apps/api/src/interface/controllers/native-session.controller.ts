import { timingSafeEqual } from 'node:crypto';
import { Body,Controller,Header,Headers,HttpCode,Inject,Optional,Param,Post,UnauthorizedException,ServiceUnavailableException,BadRequestException } from '@nestjs/common';
import { NativeSessionBindingRef,NativeSessionResolveInput } from '@repo/contracts/native-session-binding';
import { NATIVE_SESSION_OWNER,type NativeSessionOwner } from '../../application/agent-run/native-session-owner';
import { TOOL_EXECUTION_AUTHORITY, type ToolExecutionAuthority } from '../../application/agent-run/tool-execution-authority';
import { NativeMethodInvocation, NativeMethodVerification, issueNativeSkillMethodProof, verifyNativeSkillMethodProof } from '../../application/agent-run/native-skill-method-proof';
import { planChatKpiVerification } from '../../application/work-content/plan-chat-kpi-verification';
import { NativeKpiDesignReceiptRequest } from '../../application/work-content/persist-native-kpi-design';
import { KpiNativeChatHandoff, KpiSavedChatHandoff } from '../../application/work-content/prepare-kpi-recompute';
import { KpiVerificationIntent } from '../../application/work-content/plan-kpi-verification';
import { toOrgId } from '../../domain/org-id';
import { Public } from '../public.decorator';
@Controller()
export class NativeSessionController {
 constructor(@Inject(NATIVE_SESSION_OWNER) private readonly owner:NativeSessionOwner|null,
  @Optional() @Inject(TOOL_EXECUTION_AUTHORITY) private readonly authority?:ToolExecutionAuthority){}
 private internalKey(key:string|undefined){
  const expected=Buffer.from(process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY??''),actual=Buffer.from(key??'');
  if(!expected.length||expected.length!==actual.length||!timingSafeEqual(expected,actual))throw new UnauthorizedException();
  return expected.toString('utf8');
 }
 @Public() @Post('/internal/native-sessions/:bindingId/method-proof') @HttpCode(200) @Header('Cache-Control','no-store')
 async issueMethodProof(@Headers('x-deep-agent-internal-key') key:string|undefined,@Param('bindingId') bindingId:string,@Body() body:unknown){
  const secret=this.internalKey(key);
  const input=NativeMethodInvocation.safeParse(body);
  if(!input.success||!NativeSessionBindingRef.shape.bindingId.safeParse(bindingId).success)throw new BadRequestException('native_method_invalid');
  if(!this.owner||!this.authority)throw new ServiceUnavailableException('native_method_unavailable');
  const proof=await issueNativeSkillMethodProof({key:secret,owner:this.owner,authority:this.authority},bindingId,input.data);
  if(!proof)throw new UnauthorizedException('native_method_denied');
  return proof;
 }
 @Public() @Post('/internal/native-sessions/method-proof/verify') @HttpCode(200) @Header('Cache-Control','no-store')
 async verifyMethodProof(@Body() body:unknown){
  const input=NativeMethodVerification.safeParse(body);
  const key=process.env.DEEP_AGENT_SERVICE_INTERNAL_KEY??'';
  if(!input.success||!key||!this.owner||!this.authority)return {allowed:false};
  return {allowed:await verifyNativeSkillMethodProof({key,owner:this.owner,authority:this.authority},input.data)};
 }
 @Public() @Post('/internal/native-sessions/:bindingId/kpi-plan') @HttpCode(200) @Header('Cache-Control','no-store')
 async planKpi(@Headers('x-deep-agent-internal-key') key:string|undefined,@Param('bindingId') bindingId:string,@Body() body:unknown){
  this.internalKey(key);
  const input=NativeSessionResolveInput.extend({intent:KpiVerificationIntent}).strict().safeParse(body);
  if(!input.success||!NativeSessionBindingRef.shape.bindingId.safeParse(bindingId).success)throw new BadRequestException('native_kpi_plan_invalid');
  try{
   const pins=await this.owner?.readKpiPlanPins?.(bindingId,{orgId:toOrgId(input.data.orgId),parentRunId:input.data.runId,
    attemptId:input.data.attemptId,leaseEpoch:input.data.leaseEpoch});
   return planChatKpiVerification(pins??null,input.data.intent);
  }catch{return {status:'unavailable'} as const;}
 }
 @Public() @Post('/internal/native-sessions/:bindingId/kpi-saved-handoff') @HttpCode(200) @Header('Cache-Control','no-store')
 async prepareSavedKpiHandoff(@Headers('x-deep-agent-internal-key') key:string|undefined,@Param('bindingId') bindingId:string,@Body() body:unknown){
  this.internalKey(key);
  const input=NativeSessionResolveInput.extend({handoff:KpiSavedChatHandoff}).strict().safeParse(body);
  if(!input.success||!NativeSessionBindingRef.shape.bindingId.safeParse(bindingId).success)throw new BadRequestException('native_kpi_handoff_invalid');
  try{
   const prepared=await this.owner?.prepareSavedKpiHandoff?.(bindingId,{orgId:toOrgId(input.data.orgId),parentRunId:input.data.runId,
    attemptId:input.data.attemptId,leaseEpoch:input.data.leaseEpoch},input.data.handoff);
   return prepared?{status:'ready',...prepared}:{status:'unavailable'} as const;
  }catch{return {status:'unavailable'} as const;}
 }
 @Public() @Post('/internal/native-sessions/:bindingId/kpi-native-handoff') @HttpCode(200) @Header('Cache-Control','no-store')
 async prepareNativeKpiHandoff(@Headers('x-deep-agent-internal-key') key:string|undefined,@Param('bindingId') bindingId:string,@Body() body:unknown){
  this.internalKey(key);
  const input=NativeSessionResolveInput.extend({handoff:KpiNativeChatHandoff}).strict().safeParse(body);
  if(!input.success||!NativeSessionBindingRef.shape.bindingId.safeParse(bindingId).success)throw new BadRequestException('native_kpi_handoff_invalid');
  try{
   const prepared=await this.owner?.prepareNativeKpiHandoff?.(bindingId,{orgId:toOrgId(input.data.orgId),parentRunId:input.data.runId,
    attemptId:input.data.attemptId,leaseEpoch:input.data.leaseEpoch},input.data.handoff);
   return prepared?{status:'ready',...prepared}:{status:'unavailable'} as const;
  }catch{return {status:'unavailable'} as const;}
 }
 @Public() @Post('/internal/native-sessions/:bindingId/kpi-design-receipt') @HttpCode(200) @Header('Cache-Control','no-store')
 async persistKpiDesign(@Headers('x-deep-agent-internal-key') key:string|undefined,@Param('bindingId') bindingId:string,@Body() body:unknown){
  this.internalKey(key);
  const input=NativeSessionResolveInput.extend({receipt:NativeKpiDesignReceiptRequest}).strict().safeParse(body);
  if(!input.success||!NativeSessionBindingRef.shape.bindingId.safeParse(bindingId).success)throw new BadRequestException('native_kpi_receipt_invalid');
  try{
   const receipt=await this.owner?.persistKpiDesign?.(bindingId,{orgId:toOrgId(input.data.orgId),parentRunId:input.data.runId,
    attemptId:input.data.attemptId,leaseEpoch:input.data.leaseEpoch},input.data.receipt);
   return receipt?{status:'saved',receipt}:{status:'unavailable'} as const;
  }catch{return {status:'unavailable'} as const;}
 }
 @Public() @Post('/internal/native-sessions/:bindingId/resolve') @HttpCode(200) @Header('Cache-Control','no-store')
 async resolve(@Headers('x-deep-agent-internal-key') key:string|undefined,@Param('bindingId') bindingId:string,@Body() body:unknown){
  this.internalKey(key);
  const input=NativeSessionResolveInput.safeParse(body);
  if(!input.success||!NativeSessionBindingRef.shape.bindingId.safeParse(bindingId).success)throw new BadRequestException('native_session_invalid');
  if(!this.owner)throw new ServiceUnavailableException('native_session_unavailable');
  try{return await this.owner.resolve(bindingId,{orgId:toOrgId(input.data.orgId),parentRunId:input.data.runId,attemptId:input.data.attemptId,leaseEpoch:input.data.leaseEpoch});}
  catch{throw new ServiceUnavailableException('native_session_unavailable');}
 }
}

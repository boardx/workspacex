import {z} from "zod";
import {NativeSessionResolveInput} from "./native-session-binding";
import {AidtNativeGuideTurn,AidtGuideState} from "./aidt-workshop/guide";
export const AIDT_TRANSITION_TOOL="wx_aidt_transition";
export const STANDARD_AIDT_LIMITS={maxResponseBytes:131072,deadlineMs:30000} as const;
export const AidtTransitionInput=AidtNativeGuideTurn.pick({expectedRevision:true,expectedArtifactRevision:true,interpreted:true}).strict();
export const AidtTransitionOutput=z.object({applied:z.literal(true),runId:z.string(),chatMessageId:z.string(),state:AidtGuideState}).strict();
export const StandardAidtInvocation=NativeSessionResolveInput.omit({runId:true}).extend({toolCallId:z.string().min(1).max(256),permissionRequestId:z.string().uuid().optional(),toolName:z.literal(AIDT_TRANSITION_TOOL),toolArgs:AidtTransitionInput}).strict();

import type { z } from "zod";
import type { NativeSessionBindingRef, NativeSessionResolved } from "@repo/contracts/native-session-binding";
import type { TrustedSkillPackage } from "@repo/contracts/standard-capabilities";
import type { NativeKpiDesignReceipt } from "../work-content/persist-native-kpi-design";
import type { prepareKpiRecompute, prepareNativeKpiRecompute } from "../work-content/prepare-kpi-recompute";
import type { ChatKpiPlanPins } from "../work-content/plan-chat-kpi-verification";
import type { ExecutionAuthorityContext } from "./tool-execution-authority";
export const NATIVE_SESSION_OWNER=Symbol("NativeSessionOwner");
export type NativeBinding=z.infer<typeof NativeSessionBindingRef>;
export type NativeResolved=z.infer<typeof NativeSessionResolved>;
export type NativePins=readonly {stableName:string;package:z.infer<typeof TrustedSkillPackage>}[];
export interface NativeSessionOwner {
 provision(context:ExecutionAuthorityContext,pins:NativePins,interruptOn:Record<string,boolean>):Promise<NativeBinding>;
 resolve(bindingId:string,context:ExecutionAuthorityContext):Promise<NativeResolved>;
 readKpiPlanPins?(bindingId:string,context:ExecutionAuthorityContext):Promise<ChatKpiPlanPins|null>;
 prepareSavedKpiHandoff?(bindingId:string,context:ExecutionAuthorityContext,raw:unknown):
  Promise<{versionId:string;prepared:Awaited<ReturnType<typeof prepareKpiRecompute>>}|null>;
 prepareNativeKpiHandoff?(bindingId:string,context:ExecutionAuthorityContext,raw:unknown):
  Promise<{versionId:string;prepared:Awaited<ReturnType<typeof prepareNativeKpiRecompute>>}|null>;
 persistKpiDesign?(bindingId:string,context:ExecutionAuthorityContext,raw:unknown):Promise<NativeKpiDesignReceipt|null>;
 releaseForRun(orgId:ExecutionAuthorityContext["orgId"],runId:string):Promise<void>;
 release(bindingId:string,orgId:ExecutionAuthorityContext['orgId'],runId:string):Promise<void>;
}
export interface NativeSessionTransport {
 create(files:readonly {path:string;contentBase64:string}[],inputs?:readonly {path:string;contentBase64:string}[],ownerKey?:string):Promise<{sessionId:string;token:string;expiresAt:number}>;
 destroy(sessionId:string,token:string):Promise<void>;
 readMethodResult?(sessionId:string,token:string,input:unknown):Promise<unknown>;
}

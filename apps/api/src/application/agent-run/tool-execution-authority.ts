import {NATIVE_PROFILE_TOOLS} from "./native-invocation";
import {S010_NATIVE_PREPARED_TASK_MAX_WIRE_BYTES} from "@repo/contracts/risk-caller-compat";
import {createHash} from "node:crypto";
import {isRiskCallerEnvelope,prepareRiskCallerInput} from "../skill/prepare-risk-caller-input";
import {ReportFileArtifactPolicy,REPORT_FILE_POST_PUBLISH_TOOLS,NATIVE_ARTIFACT_TOOL} from "@repo/contracts/native-artifact-publish";
import {toolArgumentsDigest} from "./tool-arguments-digest";
import { NATIVE_SKILL_METHOD_ADMISSION_CHECK, NativeSkillMethodCheck, type ToolExecutionCheckOutput } from "@repo/contracts/run-control";
import { matchesNativeSkillMethod, nativeSkillMethodGrantAddress } from "./native-skill-method-admission";
import type { OrgId } from "../../domain/org-id";
import { classifyToolCallRisk, resolveSkillRiskLevels } from "../../domain/agent-run/skill-risk-level";
import type { AgentRunStore } from "./ports";
import type { ToolPermissionGrantStore } from "./tool-permission-grants";
export const TOOL_EXECUTION_AUTHORITY = Symbol("ToolExecutionAuthority");
export interface ToolExecutionCheck {
  readonly orgId: OrgId;
  readonly parentRunId: string;
  readonly attemptId: string;
  readonly leaseEpoch: number;
  readonly toolName: string;
  readonly skillStableName?: string;
  readonly permissionRequestId?: string;
  readonly toolCallId?: string;
  readonly toolArgs?: unknown;
}
export type ToolExecutionDecision = ToolExecutionCheckOutput;
export interface ToolAuthoritySnapshot {
  readonly active: boolean;
  readonly cancelRequested: boolean;
  readonly leaseValid: boolean;
  readonly attemptId: string | null;
  readonly runtimeProfile?:string;
  readonly skillVersionIds: readonly string[];
  readonly explicitlyDenied?: boolean;
  readonly pendingApprovalCall?: boolean;
  readonly allowedTools?: readonly string[];
  readonly authorizeOnce?: () => Promise<boolean>;
}
export type ExecutionAuthorityContext = Omit<ToolExecutionCheck, "toolName"> & { readonly toolName?: string };
export interface ToolAuthorityReader {
  /** Keep the run row locked for the check to avoid cancellation/grant races. */
  withSnapshot<T>(input: ExecutionAuthorityContext, check: (snapshot: ToolAuthoritySnapshot | null) => Promise<T>): Promise<T>;
}
/** Trusted runtime boundary only: neither model args nor a browser may choose org/epoch.
 * This check authorizes dispatch now; it is not a reusable grant or exactly-once token. */
export class ToolExecutionAuthority {
  constructor(private readonly reader: ToolAuthorityReader, private readonly runs: Pick<AgentRunStore, "readPinnedSkills"> & Partial<Pick<AgentRunStore,"findLocator">>,
    private readonly grants: ToolPermissionGrantStore,
    private readonly reportFilePolicy?: (input:ToolExecutionCheck)=>Promise<ReportFileArtifactPolicy|null>) {}
  check(input: ToolExecutionCheck): Promise<ToolExecutionDecision> {
    return this.reader.withSnapshot(input, async snapshot => {
      if (!snapshot || !snapshot.active) return { allowed: false, reason: "run_unavailable" };
      if (snapshot.cancelRequested) return { allowed: false, reason: "cancel_requested" };
      if (!snapshot.leaseValid) return { allowed: false, reason: "lease_lost" };
      if (snapshot.attemptId !== input.attemptId) return { allowed: false, reason: "attempt_stale" };
      // native-v1 uses its registered execute/session path, not legacy call_skill.
      // Do not let a compatibility callback imply native tool availability.
      if(snapshot.runtimeProfile==='native-v1'&&input.toolName==='call_skill'&&!NATIVE_PROFILE_TOOLS.some(name=>(name as string)===input.toolName))return {allowed:false,reason:'run_unavailable'};
      if (snapshot.allowedTools && !snapshot.allowedTools.includes(input.toolName)) return { allowed: false, reason: "run_unavailable" };
      const rawPolicy=await this.reportFilePolicy?.(input);
      const reportFile=rawPolicy?ReportFileArtifactPolicy.parse(rawPolicy):undefined;
      if(reportFile){
        if(reportFile.published&&!REPORT_FILE_POST_PUBLISH_TOOLS.some(name=>name===input.toolName))return {allowed:false,reason:"report_output_published",reportFile};
        if(input.toolName===NATIVE_ARTIFACT_TOOL&&toolArgumentsDigest(input.toolArgs)!==toolArgumentsDigest(reportFile.publication))return {allowed:false,reason:"report_output_mismatch"};
      }
      if (input.toolName === NATIVE_SKILL_METHOD_ADMISSION_CHECK) {
        if (snapshot.runtimeProfile !== "native-v1" || !input.toolCallId || input.toolCallId.length > 160 || snapshot.pendingApprovalCall || snapshot.explicitlyDenied) {
          return { allowed: false, reason: "run_unavailable" };
        }
        const method = NativeSkillMethodCheck.safeParse(input.toolArgs);
        if (!method.success) return { allowed: false, reason: "skill_task_invalid" };
        const pinned = (await this.runs.readPinnedSkills(input.orgId, snapshot.skillVersionIds))
          .filter(skill => skill.stableName === method.data.stableName);
        if (pinned.length !== 1 || !matchesNativeSkillMethod(pinned[0]!, method.data)) {
          return { allowed: false, reason: "skill_not_mounted" };
        }
        const address = nativeSkillMethodGrantAddress(input.parentRunId, method.data);
        if (!await this.grants.hasGrant(input.orgId, input.parentRunId, address)) return { allowed: false, reason: "approval_required" };
        return { allowed: true, nativeMethod: { ...method.data, toolCallId: input.toolCallId } };
      }
      const skills = input.toolName === "call_skill" ? await this.runs.readPinnedSkills(input.orgId, snapshot.skillVersionIds) : [];
      const actualSkill = input.toolArgs && typeof input.toolArgs === "object" && !Array.isArray(input.toolArgs)
        ? (input.toolArgs as Record<string, unknown>).skill_stable_name : undefined;
      if (input.toolName === "call_skill" && (typeof actualSkill !== "string"
        || (input.skillStableName !== undefined && input.skillStableName !== actualSkill)
        || !skills.some(skill => skill.stableName === actualSkill))) {
        return { allowed: false, reason: "skill_not_mounted" };
      }
      // Native call_skill dispatch chooses by stable name. Multiple immutable versions
      // must not silently pick one (or classify risk from another). Existing pins remain.
      if (input.toolName === "call_skill" && new Set(skills.filter(s => s.stableName === actualSkill).map(s => s.versionId)).size > 1) {
        return { allowed: false, reason: "skill_version_ambiguous" };
      }
      if (snapshot.explicitlyDenied) return { allowed: false, reason: "approval_required" };
      const risk = classifyToolCallRisk({ ...input, skillStableName: typeof actualSkill === "string" ? actualSkill : undefined }, resolveSkillRiskLevels(skills));
      let approvedOnce = false;
      if (risk === "L2" && (snapshot.pendingApprovalCall || !await this.grants.hasGrant(input.orgId, input.parentRunId, input.toolName))) {
        approvedOnce = await snapshot.authorizeOnce?.() ?? false;
        if (!approvedOnce) return { allowed: false, reason: "approval_required" };
      }
      let preparedSkillTask: Extract<ToolExecutionDecision,{allowed:true}>["preparedSkillTask"];
      const task=input.toolArgs&&typeof input.toolArgs==="object"&&!Array.isArray(input.toolArgs)?(input.toolArgs as Record<string,unknown>).task:undefined;
      if(input.toolName==="call_skill" && typeof task==="string" && isRiskCallerEnvelope(task)){
        try{
          const locator=await this.runs.findLocator?.(input.orgId,input.parentRunId);
          if(!locator?.projectId)throw Error("project_scope_required");
          const skill=skills.find(s=>s.stableName===actualSkill)!;
          const prepared=prepareRiskCallerInput(task,skill);
          if(JSON.parse(prepared.sampleInput)?.subjectRef?.projectId!==locator.projectId||prepared.sampleInput.length>100000)throw Error("project_scope_mismatch");
          preparedSkillTask={task:prepared.sampleInput,originalTaskDigest:createHash("sha256").update(task).digest("hex"),versionId:skill.versionId,versionDigest:prepared.versionDigest};
          if(Buffer.byteLength(JSON.stringify(preparedSkillTask),"utf8")>S010_NATIVE_PREPARED_TASK_MAX_WIRE_BYTES)throw Error("native_task_profile_too_large");
        }catch{return {allowed:false,reason:"skill_task_invalid"};}
      }
      return { allowed: true, ...(preparedSkillTask?{preparedSkillTask}:{}), ...(approvedOnce ? { approvedOnce: true as const } : {}), ...(reportFile ? { reportFile } : {}) };
    });
  }
}

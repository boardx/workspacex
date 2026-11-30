import { readCurrentScenarioAnalysisDraft } from "../skill/prepare-scenario-analysis-trial";
import type { SyntheticTrialProject } from "../skill/synthetic-trial-project";
import { readCurrentDocumentReviewDraft } from "../skill/prepare-document-review-trial";
import { TaskGatesDraftReadInput } from "@repo/contracts/task-gates-source-candidate";
import { readW002TrialProgress, type W002ProgressAuthority } from "../work-content/read-w002-trial-progress";
import { readCurrentTaskGatesDraft } from "../skill/prepare-task-gates-source-trial";
import { readCurrentDecisionScreenDraft } from "../skill/prepare-decision-screen-trial";
import { readCurrentProcessMapDraft } from "../skill/prepare-process-map-trial";
import { readCurrentSupportDraft } from "../skill/prepare-support-reply-trial";
import { readCurrentW009RiskPreparation } from "../skill/read-w009-risk-preparation";
import { readCurrentSynthesisGaps } from "../skill/prepare-synthesis-gap-trial";
import { assessDecisionComparisonEvidence, frameDecision } from "../work-content/frame-decision";
import { ProjectSourceVersionStale, type ProjectSourceReader } from "../work-content/project-source-reader";
import { createHash } from "node:crypto";
import { ProcessInspectionStale, type ProcessInputInspector } from "../work-content/process-input-inspection-port";
import { readActionItemStatusSnapshot } from "../work-content/prepare-action-item-status";
import type {z} from 'zod';
import type {OrgId} from '../../domain/org-id';
import {STANDARD_CONTEXT_TOOLS as C,ProjectListOutput,ProjectReadOutput,BoardTaskSnapshotOutput,ProcessInputInspectionOutput} from '@repo/contracts/standard-context-tools';
import {listProjects,type ListProjectsDeps} from '../project/list-projects';
import {getProjectOverview,type GetProjectOverviewDeps} from '../project/get-project-overview';
import {citeSources,type RunCitationLedger} from './standard-cite';
export interface TrustedContextActor {readonly orgId:OrgId;readonly userId:string;readonly threadId:string;readonly projectId:string|null;readonly modelRequestAccounting?:import("@repo/contracts/retrieval-accounting").RetrievalAccountingContext;}
export interface StandardKnowledgeSource {
 search(actor:TrustedContextActor,input:z.infer<typeof C.wx_knowledge_search.input>):Promise<z.infer<typeof C.wx_knowledge_search.output>>;
 read(actor:TrustedContextActor,input:z.infer<typeof C.wx_knowledge_read.input>):Promise<z.infer<typeof C.wx_knowledge_read.output>>;
}
export const STANDARD_CONTEXT_SERVICE=Symbol('StandardContextService');
export class StandardContextService {
 constructor(private lists:ListProjectsDeps,private overview:GetProjectOverviewDeps,private knowledge:StandardKnowledgeSource, private board?: Parameters<typeof readActionItemStatusSnapshot>[0], private processInspector?: ProcessInputInspector, private projectSources?: ProjectSourceReader, private savedTrials?: Parameters<typeof readCurrentSynthesisGaps>[0] & { authorityReader?: W002ProgressAuthority; scenarioPolicy?: SyntheticTrialProject }){}
 async projects(actor:TrustedContextActor,input:z.infer<typeof C.wx_project_list.input>){
  const projects=await listProjects(this.lists,{orgId:actor.orgId,actorId:actor.userId});
  return ProjectListOutput.parse({projects:input.query?projects.filter(p=>p.name.toLowerCase().includes(input.query!.toLowerCase())):projects,observedAt:new Date().toISOString()});
 }
 async project(actor:TrustedContextActor,input:z.infer<typeof C.wx_project_read.input>){
  return ProjectReadOutput.parse({overview:await getProjectOverview(this.overview,{orgId:actor.orgId,userId:actor.userId,projectId:input.projectId}),observedAt:new Date().toISOString(),sourceRefs:[{kind:'project-overview',projectId:input.projectId}]});
 }
 async documentReviewDraft(actor: TrustedContextActor, input: z.infer<typeof C.wx_document_review_draft_read.input>, authorOnly: boolean) {
  if (!authorOnly || !actor.projectId || !this.savedTrials) return { status: "unavailable" } as const;
  return await readCurrentDocumentReviewDraft(this.savedTrials, { ...actor, projectId: actor.projectId }, input)
    ?? { status: "unavailable" } as const;
 }
 async taskGatesDraft(actor: TrustedContextActor, input: z.infer<typeof C.wx_task_gates_draft_read.input>, authorOnly: boolean) {
  if (!authorOnly || !actor.projectId || !this.savedTrials) return { status: "unavailable" } as const;
  const scopedActor = { ...actor, projectId: actor.projectId };
  if (input.progress) {
   const authorityReader = this.savedTrials.authorityReader;
   const run = actor.modelRequestAccounting;
   if (!authorityReader || !run || run.orgId !== actor.orgId) return { status: "unavailable" } as const;
   return await readW002TrialProgress({ ...this.savedTrials, authorityReader }, scopedActor, {
    orgId: actor.orgId, parentRunId: run.runId, attemptId: run.attemptId, leaseEpoch: run.leaseEpoch,
   }, input.progress) ?? { status: "unavailable" } as const;
  }
  const receipt = TaskGatesDraftReadInput.safeParse(input);
  if (!receipt.success) return { status: "unavailable" } as const;
  return await readCurrentTaskGatesDraft(this.savedTrials, scopedActor, receipt.data)
    ?? { status: "unavailable" } as const;
 }
 async decisionScreenDraft(actor: TrustedContextActor, input: z.infer<typeof C.wx_decision_screen_draft_read.input>, authorOnly: boolean) {
  if (!authorOnly || !actor.projectId || !this.savedTrials) return { status: "unavailable" } as const;
  return await readCurrentDecisionScreenDraft(this.savedTrials, { ...actor, projectId: actor.projectId }, input)
    ?? { status: "unavailable" } as const;
 }
 async processMapDraft(actor: TrustedContextActor, input: z.infer<typeof C.wx_process_map_draft_read.input>, authorOnly: boolean) {
  if (!authorOnly || !actor.projectId || !this.savedTrials) return { status: "unavailable" } as const;
  return await readCurrentProcessMapDraft(this.savedTrials, { ...actor, projectId: actor.projectId }, input)
    ?? { status: "unavailable" } as const;
 }
 async supportDraft(actor: TrustedContextActor, input: z.infer<typeof C.wx_support_draft_read.input>, authorOnly: boolean) {
  if (!authorOnly || !actor.projectId || !this.savedTrials) return { status: "unavailable" } as const;
  return await readCurrentSupportDraft(this.savedTrials, { ...actor, projectId: actor.projectId }, input)
    ?? { status: "unavailable" } as const;
 }
 async decisionFraming(actor: TrustedContextActor, input: z.infer<typeof C.wx_decision_framing.input>, authorOnly: boolean) {
  const { evidence: requested, gapReceipt, riskPreparationReceipt, scenarioReceipt, comparisonEvidence, ...framing } = input;
  if (!actor.projectId) return { status: "unavailable" } as const;
  if ((requested?.length || gapReceipt || riskPreparationReceipt || scenarioReceipt || comparisonEvidence) && !authorOnly) return { status: "unavailable" } as const;

  try {
   const gaps = gapReceipt && this.savedTrials
    ? await readCurrentSynthesisGaps(this.savedTrials, actor, actor.projectId, gapReceipt)
    : undefined;
   if (gapReceipt && !gaps) return { status: "unavailable" } as const;
   const riskPreparation = riskPreparationReceipt && this.savedTrials
    ? await readCurrentW009RiskPreparation(this.savedTrials, { ...actor, projectId: actor.projectId }, riskPreparationReceipt)
    : null;
   if (riskPreparationReceipt && !riskPreparation) return { status: "unavailable" } as const;
   const riskOptionIds = new Set(riskPreparation?.draft.options.map(option => option.optionId));
   const framingOptionIds = new Set(framing.options.map(option => option.optionId));
   if (framingOptionIds.size && [...riskOptionIds].some(optionId => !framingOptionIds.has(optionId))) {
    return { status: "unavailable" } as const;
   }
   const scenario = scenarioReceipt && this.savedTrials
    ? await readCurrentScenarioAnalysisDraft(this.savedTrials, { ...actor, projectId: actor.projectId }, scenarioReceipt)
    : null;
   const scenarioOption = scenario && framing.options.find(option => option.optionId === scenario.draft.decisionObject);
   if (scenarioReceipt && (!scenario || !scenarioOption)) return { status: "unavailable" } as const;
   const comparisonStop = comparisonEvidence && this.savedTrials
    ? await assessDecisionComparisonEvidence(this.savedTrials, { ...actor, projectId: actor.projectId }, framing, comparisonEvidence)
    : undefined;
   if (comparisonEvidence && !comparisonStop) return { status: "unavailable" } as const;
   let evidence;
   if (requested?.length) {
    if (!this.projectSources || new Set(requested.map(source => source.versionId)).size !== requested.length) {
     return { status: "unavailable" } as const;
    }
    const sources = await this.projectSources.read(actor.orgId, actor.userId, actor.projectId, requested, { requireCurrentSources: true });
    const refs = sources.map(source => ({ versionId: source.versionId, sha256: source.contentHash }));
    const bindingSha256 = createHash("sha256").update(JSON.stringify([
     "decision-framing-evidence-v1", actor.orgId, actor.projectId, actor.userId, actor.threadId, framing, refs,
    ])).digest("hex");
    evidence = { status: "unreviewed" as const, refs, bindingSha256 };
   }
   const draft = frameDecision(framing, evidence);
   if (draft.status !== "draft" || (!gaps && !riskPreparation && !scenario && !comparisonStop)) return draft;
   return C.wx_decision_framing.output.parse({
    ...draft,
    draft: {
     ...draft.draft,
     ...(gaps ? {
      evidenceGaps: gaps,
      // The current gap reader has revalidated the owner-scoped S171 upstream.
      briefingReadiness: { status: "insufficient-evidence", code: "S020_BLUF_UNSUPPORTED" },
     } : {}),
     ...(comparisonStop ? { comparisonStop } : {}),
     ...(scenario && scenarioOption ? {
      scenarioPreparation: { ...scenario, optionId: scenarioOption.optionId },
     } : {}),
     ...(riskPreparation ? {
      riskPreparation: {
       ...riskPreparation,
       framingCoverage: framingOptionIds.size
        ? { mode: "matched-options", optionsWithoutRiskPreparation: [...framingOptionIds].filter(id => !riskOptionIds.has(id)) }
        : { mode: "receipt-only" },
      },
     } : {}),
    },
   });
  } catch (error) {
   return { status: error instanceof ProjectSourceVersionStale ? "stale" : "unavailable" } as const;
  }
 }
 async processInputInspection(actor: TrustedContextActor, input: z.infer<typeof C.wx_process_input_inspection.input>) {
  if (!this.processInspector || !actor.projectId) return { status: "unavailable" } as const;
  try {
   const { expectedPreviewSha256, ...inspection } = input;
   const result = await this.processInspector.inspect(actor.orgId, actor.userId, inspection, actor.projectId, { requireCurrentSources: true });
   const sha256 = createHash("sha256").update(JSON.stringify([
    "W055-preview-v1", actor.orgId, actor.projectId, actor.userId, inspection, result,
   ])).digest("hex");
   if (expectedPreviewSha256 && expectedPreviewSha256 !== sha256) return { status: "stale" } as const;
   const evidence = result.issues.some(issue => issue === "NO_EVIDENCE_DECLARED" || issue === "NO_OBSERVATIONAL_SOURCE_DECLARED")
    ? "missing" : "declared-unverified";
   return ProcessInputInspectionOutput.parse({
    status: "read", result,
    preview: { status: "blocked", evidence, blockedAt: "intake", nextReview: "confirm-owner-and-policy", sha256 },
   });
  } catch (error) {
   if (error instanceof ProcessInspectionStale) return { status: "stale" } as const;
   if (error instanceof Error && "code" in error && error.code === "PROCESS_INPUT_UNAVAILABLE") {
    return { status: "unavailable" } as const;
   }
   throw error;
  }
 }
 async boardTaskSnapshot(actor: TrustedContextActor, input: z.infer<typeof C.wx_board_task_snapshot.input>) {
  if (!this.board || !actor.projectId) return BoardTaskSnapshotOutput.parse({ status: "unavailable" });
  const snapshot = await readActionItemStatusSnapshot(this.board, {
    orgId: actor.orgId, userId: actor.userId, projectId: actor.projectId, taskId: input.taskId, now: new Date(),
  });
  if (snapshot.status === "read" && input.expectedSha256 && snapshot.source.sha256 !== input.expectedSha256) {
    return BoardTaskSnapshotOutput.parse({ status: "stale" });
  }
  return BoardTaskSnapshotOutput.parse(snapshot);
 }
 search(actor:TrustedContextActor,input:z.infer<typeof C.wx_knowledge_search.input>){return this.knowledge.search(actor,input);}
 read(actor:TrustedContextActor,input:z.infer<typeof C.wx_knowledge_read.input>){return this.knowledge.read(actor,input);}
 /** #4227：`wx_cite` —— 逐条经 `knowledge.read` 重读校验，通过的记到 run 账本（见 standard-cite.ts）。 */
 cite(actor:TrustedContextActor,runId:string,input:z.infer<typeof C.wx_cite.input>,ledger:RunCitationLedger){return citeSources({knowledge:this.knowledge,ledger},actor,runId,input);}
}

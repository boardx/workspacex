import { DocumentReviewDraftReadInput, DocumentReviewDraftReadOutput } from "./document-review-candidate";
import { TaskGatesPrivateChatInput, TaskGatesPrivateChatModelInput, TaskGatesPrivateChatOutput } from "./task-gates-source-candidate";
import { DecisionScreenDraftReadInput, DecisionScreenDraftReadOutput } from "./decision-screen-candidate";
import { ProcessMapDraftReadInput, ProcessMapDraftReadOutput } from "./process-map-candidate";
import { SupportDraftReadInput, SupportDraftReadOutput } from "./support-reply-candidate";
import {z} from 'zod';
import {QueryTask,RetrievalChannelPlan} from './context-pack';
import {AnchorKind} from './artifact';
import * as Project from './project';
import {NativeSessionResolveInput} from './native-session-binding';
import { DecisionFramingInput, DecisionFramingOutput } from './decision-framing-preview';
import {CitationAnchorKind} from './chat';
import { ProcessInspectionChatInput, ProcessInspectionPreview, ProcessInspectionResult } from './process-input-inspection';
export const STANDARD_CONTEXT_LIMITS={maxIndexedCandidates:100,maxResults:20,maxReadBytes:4194304,maxTextChars:60000,maxResponseBytes:1048576,deadlineMs:30000} as const;
export const KnowledgeSearchInput=z.object({query:z.string().min(1).max(2000).regex(/\S/),scope:z.enum(['current-files','organization-index','organization-hybrid']).optional(),projectId:z.string().min(1).max(256).optional(),queryTask:QueryTask.optional(),limit:z.number().int().min(1).max(STANDARD_CONTEXT_LIMITS.maxResults).optional()}).strict();
export const KnowledgeReadInput=z.object({sourceId:z.string().min(1).max(512),versionId:z.string().min(1).max(2048),projectId:z.string().min(1).max(256).optional()}).strict();
export const ProjectListInput=z.object({query:z.string().max(200).optional()}).strict();
export const ProjectReadInput=Project.operations.getProjectOverview.in;
export const BoardTaskSnapshotInput = z.object({
  taskId: z.string().min(1).max(160),
  expectedSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();
export const BoardTaskSnapshotOutput = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unavailable") }).strict(),
  z.object({ status: z.literal("stale") }).strict(),
  z.object({
    status: z.literal("read"),
    facts: z.object({
      status: z.enum(["inbox", "todo", "in_progress", "review", "done"]),
      dueAt: z.string().datetime().nullable(),
      needsOwner: z.boolean(),
    }).strict(),
    source: z.object({
      projectId: z.string(), taskId: z.string(), updatedAt: z.string().datetime(),
      sha256: z.string().regex(/^[a-f0-9]{64}$/), observedAt: z.string().datetime(),
      grain: z.literal("utc-calendar-day"),
    }).strict(),
  }).strict(),
]);
export const ProcessInputInspectionOutput = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unavailable") }).strict(),
  z.object({ status: z.literal("stale") }).strict(),
  z.object({ status: z.literal("read"), result: ProcessInspectionResult, preview: ProcessInspectionPreview }).strict(),
]);
const FileContextCitation=z.object({kind:z.enum(['chat-attachment','canvas-artifact']),sourceRecordId:z.string(),threadId:z.string(),messageId:z.string(),projectId:z.string().nullable()}).strict();
export const IndexedContextCitation=z.object({kind:z.literal('indexed-segment'),segmentId:z.string(),artifactId:z.string(),artifactVersionId:z.string(),projectId:z.string().nullable(),anchor:z.object({kind:AnchorKind,locator:z.string()})}).strict();
export const ContextCitation=z.union([FileContextCitation,IndexedContextCitation]);
export const KnowledgeSearchOutput=z.object({items:z.array(z.object({sourceId:z.string(),versionId:z.string(),title:z.string(),excerpt:z.string(),citationAnchor:ContextCitation})).max(STANDARD_CONTEXT_LIMITS.maxResults),scopeMode:z.enum(['existing-file-retrieval','organization-index-fts','organization-index-hybrid']),coverage:z.literal('primary-file-index').optional(),retrievalPlan:z.array(RetrievalChannelPlan).optional(),truncated:z.boolean()}).strict();
export const KnowledgeReadOutput=z.object({sourceId:z.string(),sourceVersion:z.string(),content:z.string().max(STANDARD_CONTEXT_LIMITS.maxTextChars),citationAnchor:ContextCitation,accessibleAt:z.string().datetime(),truncated:z.boolean(),contentKind:z.enum(['extracted-source','indexed-segment']),title:z.string().max(512).optional()}).strict();
export const ProjectListOutput=z.object({projects:Project.operations.listProjects.out,observedAt:z.string().datetime()}).strict();
export const ProjectReadOutput=z.object({overview:Project.operations.getProjectOverview.out,observedAt:z.string().datetime(),sourceRefs:z.array(z.object({kind:z.literal('project-overview'),projectId:z.string()}))}).strict();
/**
 * #4227 —— `wx_cite`：模型声明「这条回答引用了哪几处来源」。服务端逐条重读（与 `wx_knowledge_read`
 * 同一条授权 + 版本校验），通过的才记到本次 run 上，写回时编号 1..n 落进 `chat_citations`。
 * 锚点三形态与 `chat.CitationAnchorKind` 同源（不留第二份枚举）。
 */
export const CiteAnchor=z.object({kind:CitationAnchorKind,page:z.number().int().positive().optional(),range:z.string().min(1).max(200).optional(),messageId:z.string().min(1).max(256).optional()}).strict();
export const CiteInput=z.object({citations:z.array(z.object({sourceId:z.string().min(1).max(512),versionId:z.string().min(1).max(2048),projectId:z.string().min(1).max(256).optional(),anchor:CiteAnchor.optional(),quote:z.string().min(1).max(500).optional()}).strict()).min(1).max(STANDARD_CONTEXT_LIMITS.maxResults)}).strict();
export const CiteRejectReason=z.enum(['source_not_visible','anchor_invalid','quote_not_found','run_not_active']);
export const CiteOutput=z.object({accepted:z.array(z.object({index:z.number().int().positive(),sourceId:z.string(),sourceFullName:z.string()})),rejected:z.array(z.object({sourceId:z.string(),reason:CiteRejectReason}))}).strict();
const identity=NativeSessionResolveInput.omit({runId:true}).extend({toolCallId:z.string().min(1).max(256),permissionRequestId:z.string().uuid().optional()});
export const STANDARD_CONTEXT_TOOLS={wx_knowledge_search:{input:KnowledgeSearchInput,output:KnowledgeSearchOutput},wx_knowledge_read:{input:KnowledgeReadInput,output:KnowledgeReadOutput},wx_project_list:{input:ProjectListInput,output:ProjectListOutput},wx_project_read:{input:ProjectReadInput,output:ProjectReadOutput},wx_cite:{input:CiteInput,output:CiteOutput},wx_board_task_snapshot:{input:BoardTaskSnapshotInput,output:BoardTaskSnapshotOutput},wx_process_input_inspection:{input:ProcessInspectionChatInput,output:ProcessInputInspectionOutput},wx_decision_framing:{input:DecisionFramingInput,output:DecisionFramingOutput},wx_document_review_draft_read:{input:DocumentReviewDraftReadInput,output:DocumentReviewDraftReadOutput},wx_task_gates_draft_read:{input:TaskGatesPrivateChatModelInput,output:TaskGatesPrivateChatOutput},wx_decision_screen_draft_read:{input:DecisionScreenDraftReadInput,output:DecisionScreenDraftReadOutput},wx_process_map_draft_read:{input:ProcessMapDraftReadInput,output:ProcessMapDraftReadOutput},wx_support_draft_read:{input:SupportDraftReadInput,output:SupportDraftReadOutput}} as const;
export const StandardContextInvocation=z.discriminatedUnion('toolName',[
 identity.extend({toolName:z.literal('wx_knowledge_search'),toolArgs:KnowledgeSearchInput}).strict(),identity.extend({toolName:z.literal('wx_knowledge_read'),toolArgs:KnowledgeReadInput}).strict(),
 identity.extend({toolName:z.literal('wx_project_list'),toolArgs:ProjectListInput}).strict(),identity.extend({toolName:z.literal('wx_project_read'),toolArgs:ProjectReadInput}).strict(),
 identity.extend({toolName:z.literal('wx_cite'),toolArgs:CiteInput}).strict(),
 identity.extend({toolName:z.literal('wx_board_task_snapshot'),toolArgs:BoardTaskSnapshotInput}).strict(),
 identity.extend({toolName:z.literal('wx_document_review_draft_read'),toolArgs:DocumentReviewDraftReadInput}).strict(),
 identity.extend({toolName:z.literal('wx_task_gates_draft_read'),toolArgs:TaskGatesPrivateChatInput}).strict(),
 identity.extend({toolName:z.literal('wx_decision_screen_draft_read'),toolArgs:DecisionScreenDraftReadInput}).strict(),
 identity.extend({toolName:z.literal('wx_process_map_draft_read'),toolArgs:ProcessMapDraftReadInput}).strict(),
 identity.extend({toolName:z.literal('wx_support_draft_read'),toolArgs:SupportDraftReadInput}).strict(),
 identity.extend({toolName:z.literal('wx_decision_framing'),toolArgs:DecisionFramingInput}).strict(),
 identity.extend({toolName:z.literal('wx_process_input_inspection'),toolArgs:ProcessInspectionChatInput}).strict(),
]);

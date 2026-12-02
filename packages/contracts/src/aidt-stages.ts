/** AIDT shared working drafts. User approved A+B review; saving never confirms learning completion. */
import { z } from "zod";
import { AIDT_SAVED_FIELD_MAX_LENGTH } from "./aidt-workshop/types";
import { AidtGuideMaterials } from "./aidt-workshop/guide";
export const STAGE_REQUEST_BODY_LIMIT_BYTES = 256 * 1024;
export const AIDT_STAGE_IDEA_LIMIT = 100;
export const AIDT_DEMO_TURN_MARKER = "（演示资料）";
export function isStageRequestTooLarge(value: unknown): boolean { return new TextEncoder().encode(JSON.stringify(value)).length > STAGE_REQUEST_BODY_LIMIT_BYTES; }
const greeting = /^(?:(?:你|您)好(?:呀|啊)?|大家好|嗨|哈[喽啰]|hello|hi|hey)[\s!！。.?？~～]*$/iu;

/** Earlier clients sometimes copied the first Chat greeting into a problem draft. */
export function isAidtGreetingText(value: string): boolean { return greeting.test(value.trim()); }

export function isAidtProblemControlText(value: string): boolean {
  return isAidtGreetingText(value) || /^(?:确认|已确认|确认无误|好的?|收到|同意|继续|可以|是的|ok)[\s!！。.?？~～]*$/iu.test(value.trim());
}

/** Read-only identity for the original single-problem stage format, before entity directories. */
export const AIDT_LEGACY_PROBLEM = "legacy-stage-problem";
export function isAidtLegacyProblem(fields:Record<string,string>) {
  return !Object.keys(fields).some(key=>key==="problemHandoffEntity" || key.startsWith("problemEntity:") || key.startsWith("problemDraft:"))
    && Boolean(fields.initial || fields.rewrittenTheme || fields.scene);
}

export function aidtEntitySourceHref(projectId: string, stageId: number, entity: string, revision: number) {
  const query = new URLSearchParams({ step: String(stageId), entity, entityRevision: String(revision) });
  return `/aidt/${encodeURIComponent(projectId)}?${query}`;
}

export function aidtInterviewTitle(code: string, displayName?: string): string {
  const name = displayName?.trim();
  return name && name !== code ? code + " · " + name : code;
}

export const StageId = z.number().int().min(1).max(6);
// Persisted revisions and SQL pagination parameters use PostgreSQL integer columns.
const maxStageRevision = 2147483647;
const revision = z.number().int().max(maxStageRevision);
const text = z.string().max(AIDT_SAVED_FIELD_MAX_LENGTH);
const referenceText = text.refine((v) => !/(?:data:|blob:)/i.test(v), "Use an uploaded reference, not embedded image bytes");
export const ImageAttachment = z.object({attachmentId:z.string().min(1).max(200),threadId:z.string().min(1).max(200),name:text}).strict();
export const DiscoveryCard = z.object({ id: text, participantCode: text, headline: text, headlineKind: z.enum(["quote", "student-summary"]), context: text, quote: text, sourceRef: text, photoRef: referenceText, photoAttachment: ImageAttachment.optional() }).strict();
export const StageDraft = z.object({
  fields: z.record(text).refine((v) => Object.keys(v).length <= 100),
  ideas: z.array(z.object({ id: text, title: text, description: text, image: z.literal("").optional(), imageName: text.optional(), imageAttachment:ImageAttachment.optional() }).strict()).max(AIDT_STAGE_IDEA_LIMIT),
  selectedIdeaId: text, selectionReasons: z.record(text).optional(), unboundReason: text.optional(), discoveryCards: z.array(DiscoveryCard).max(100).optional(),
}).strict();
export const SourceStageRevision = z.object({ stageId: StageId, revision: revision.positive() }).strict();
export const IdeaHmwSource = z.object({
  revision: revision.positive(),
  id: z.string().trim().min(1).max(256),
  text: z.string().trim().min(1).max(2000),
}).strict();

export function readIdeaHmwSource(value?: string): z.infer<typeof IdeaHmwSource> | null {
  if (!value || value.length > 6000) return null;
  try {
    const parsed = IdeaHmwSource.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function isAidtConfirmedHmwSource(stage: SharedStageValue | null, source: z.infer<typeof IdeaHmwSource>): boolean {
  if (stage?.stageId !== 3 || stage.revision !== source.revision) return false;
  try {
    const hmw = JSON.parse(stage.content.draft.fields["definitionHmw:" + source.id] ?? "null");
    return hmw?.id === source.id && hmw.confirmed === true && hmw.archived === false
      && typeof hmw.text === "string" && hmw.text.trim() === source.text;
  } catch {
    return false;
  }
}

export const SummaryReport = z.object({
  markdown: z.string().max(100000),
  sourceStageRevisions: z.array(SourceStageRevision).max(6).refine(
    (refs) => new Set(refs.map((r) => r.stageId)).size === refs.length,
    "Use one source revision per stage",
  ),
  confirmedAtRevision: revision.positive().optional(),
}).strict();
const ReportEntityId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/)
  .refine(id => !Object.prototype.hasOwnProperty.call(Object.prototype, id));
export const StageContent = z.object({
  schemaVersion: z.literal(1),
  draft: StageDraft,
  guideMaterials: AidtGuideMaterials.optional(),
  guideEvidence: z.record(z.string().regex(/^[a-f0-9]{64}$/)).optional(),
  summaryReport: SummaryReport.optional(),
  reports: z.record(ReportEntityId, SummaryReport).optional(),
}).strict();
export const SharedStage = z.object({ projectId: z.string().min(1), stageId: StageId, revision: revision.positive(), content: StageContent, sourceStageRevisions: z.array(SourceStageRevision), updatedBy: z.string().min(1), updatedAt: z.string().datetime() });
export const StageSummary = z.object({ stageId: StageId, revision: revision.nonnegative(), updatedBy: z.string().nullable(), updatedAt: z.string().datetime().nullable() });
export const StageError = z.enum(["AIDT_STAGE_PREREQUISITE", "AIDT_STAGE_SOURCE_STALE", "AIDT_STAGE_NOT_FOUND", "AIDT_STAGE_READONLY", "AIDT_STAGE_REVISION_CONFLICT", "AIDT_STAGE_OPERATION_CONFLICT", "AIDT_STAGE_INVALID", "AIDT_STAGE_TOO_LARGE", "AIDT_STAGE_UNAVAILABLE"]);
const location = z.object({ projectId: z.string().min(1), stageId: StageId });
export const AIDT_ENTITY_THREAD_PREFIX = "thr_aidt_";
export const AidtEntityId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
export const AidtTimerLocation = location.extend({ entityId: AidtEntityId });
const timerMs = z.number().int().min(0).max(86_400_000);
export const AidtTimerCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), durationMs: timerMs.positive() }).strict(),
  z.object({ action: z.literal("add"), durationMs: timerMs.positive() }).strict(),
  z.object({ action: z.literal("pause") }).strict(),
  z.object({ action: z.literal("resume") }).strict(),
  z.object({ action: z.literal("close") }).strict(),
]);
export const AidtTimerState = z.object({ remainingMs: timerMs, endsAtMs: z.number().int().nullable() });
export const AidtTimerResponse = z.object({ timer: AidtTimerState.nullable(), nowMs: z.number().int(), canControl: z.boolean() });
export type AidtTimer = z.infer<typeof AidtTimerState>;
export type AidtTimerAction = z.infer<typeof AidtTimerCommand>;
export const AIDT_TIMER_PATH = "/projects/:projectId/aidt/stages/:stageId/entities/:entityId/timer";
export const AIDT_PROTOTYPE_INTAKE_FIELDS = [
  "verificationQuestion", "beforeTestBelief", "verificationBasis", "verificationLimits", "type", "situation", "task",
] as const;
export const AidtIntakeFieldId = z.enum([
  "people", "scene", "initial", "whyWorthStudying", "sourceDetails",
  "participant", "goal", "original", "quote", "context",
  "priorBelief", "observation", "personaName", "personaSituation", "personaBehavior", "personaNeed", "hmwText",
  "sketchIdea", "scamperIdea",
  ...AIDT_PROTOTYPE_INTAKE_FIELDS,
]);
export type AidtIntakeFieldId = z.infer<typeof AidtIntakeFieldId>;
export const AidtIntakeState = z.object({
  revision: revision.positive(),
  phase: z.enum(["collecting", "reviewing", "confirmed"]),
  nextField: z.object({ id: AidtIntakeFieldId, label: z.string().min(1) }).strict().nullable(),
}).strict();
export type AidtIntakeState = z.infer<typeof AidtIntakeState>;
const guidedEntityLocation = location.extend({ stageId: z.union([z.literal(1), z.literal(2)]), entityId: AidtEntityId }).strict();
const intakeLocation = guidedEntityLocation.extend({ stageId: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]) });
export type AidtIntakeStageId = z.infer<typeof intakeLocation>["stageId"];
const entityLocation = location.extend({ entityId: AidtEntityId, purpose: z.enum(["stage", "report"]) }).strict()
  .refine(value => value.purpose !== "report" || value.stageId === 6);
// Saving appends expectedRevision + 1, so the base must leave room for that new row.
export const SaveInput = location.extend({ operationId: z.string().uuid(), expectedRevision: revision.nonnegative().max(maxStageRevision - 1), content: StageContent, sourceStageRevisions: z.array(SourceStageRevision).max(5), reportEntityId: ReportEntityId.optional() }).strict().superRefine((v,ctx) => {
  if (new Set(v.sourceStageRevisions.map((r)=>r.stageId)).size !== v.sourceStageRevisions.length || v.sourceStageRevisions.some((r)=>r.stageId >= v.stageId)) ctx.addIssue({code:"custom",path:["sourceStageRevisions"],message:"Use distinct earlier stages"});
  if (v.content.summaryReport && v.stageId !== 6) ctx.addIssue({code:"custom",path:["content","summaryReport"],message:"Summary report belongs to stage six"});
  if (v.content.reports !== undefined || (v.reportEntityId !== undefined && (v.stageId !== 6 || !v.content.summaryReport))) ctx.addIssue({code:"custom",path:["reportEntityId"],message:"Send a single report entity update"});
  if (isStageRequestTooLarge(v)) ctx.addIssue({code:"custom",message:"Stage request too large"});
});
export const operations = {
  intake: { method: "GET", path: "/projects/:projectId/aidt/stages/:stageId/entities/:entityId/intake", in: intakeLocation, out: AidtIntakeState, err: StageError },
  reconcileEntity: { method:"POST", path:"/projects/:projectId/aidt/stages/:stageId/entities/:entityId/reconcile", in:guidedEntityLocation,out:z.object({updated:z.boolean()}),err:StageError },
  entityThread: { method: "PUT", path: "/projects/:projectId/aidt/stages/:stageId/entities/:entityId/thread", in: entityLocation, out: z.object({ threadId: z.string().min(1), defaultAgentId: z.string().min(1).optional() }), err: StageError },
  revision: { method: "GET", path: "/projects/:projectId/aidt/stages/:stageId/revision/:revision", in: location.extend({ revision: revision.positive() }), out: z.object({ stage: SharedStage.nullable() }), err: StageError },
  list: { method:"GET", path:"/projects/:projectId/aidt/stages", in:z.object({projectId:z.string().min(1)}), out:z.object({items:z.array(StageSummary.extend({ confirmed: z.boolean().optional(), unlocked: z.boolean().optional() })), reportConfirmed: z.boolean().optional(), reportUnlocked: z.boolean().optional()}), err:StageError },
  get: { method:"GET", path:"/projects/:projectId/aidt/stages/:stageId", in:location, out:z.object({stage:SharedStage.nullable()}), err:StageError },
  save: { method:"PUT", path:"/projects/:projectId/aidt/stages/:stageId", in:SaveInput, out:z.object({stage:SharedStage,replayed:z.boolean()}), err:StageError },
  history: { method:"GET", path:"/projects/:projectId/aidt/stages/:stageId/revisions", in:location.extend({beforeRevision:revision.positive().optional(),limit:z.number().int().min(1).max(100).default(20)}), out:z.object({items:z.array(SharedStage),nextBeforeRevision:revision.positive().nullable()}), err:StageError },
} as const;
export type SharedStageValue = z.infer<typeof SharedStage>;
export type SaveStageInput = z.infer<typeof SaveInput>;

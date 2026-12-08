import { readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { readAidtInterviewMaterials, interviewDocumentText, interviewAudioText, readAidtInterviewTranscript, readAidtInterviews } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { AidtOutputEditTarget, AidtOutputEditCommand } from "@repo/contracts/aidt-workshop/output-edits";
import { useOutputEdits } from "./output-edits";
import { problemGuideInstruction, skippedProblemQuestion } from "./guide-problem";
import { explicitInterviewTurn } from "./guide-interview";
import { rethrowCreditConsumption } from "../billing/credit-consumption";
import { changeTestGuideBasis, reconcileGuideDraft, validateGuideTestReferences } from "./guide-native-save";
import { confirmedScopes } from "./guide-enrollment";
import { discloseGuideStage } from "./guide-evidence";
import { incompleteGuides, projectWorkshopProgress } from "./guide-progress";
import { aidtStageHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import { hasAidtReportChapters } from "@repo/contracts/aidt-workshop/report-chapters";
import type { GuideDialogueContext, GuideDialogueInterpreter } from "./guide-dialogue";
import { useAidtGuide } from "./guide-service";
import { roundInstruction } from "./guide-round";
import { AidtGuideCommand, AidtNativeGuideTurn, type AidtGuideField, type AidtGuideStage, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { readAidtStageIntake, runAidtStageSave } from "./save-workflow";
import { type AidtTimerAction } from "@repo/contracts/aidt-stages";
import { transitionAidtTimer } from "./timer";
import { AIDT_BRAINSTORM_PREFIX, AIDT_BRAINSTORM_SELECTION_FIELD, AIDT_CRAZY_EIGHTS_DURATION_MS,
  aidtBrainstormRoundCompletionKey, aidtBrainstormRoundSelectionKey, readAidtBrainstorm,
  readAidtBrainstormRoundCompletion, readAidtBrainstormSelection, readAidtBrainstorms } from "@repo/contracts/aidt-brainstorm";
import { randomUUID } from "node:crypto";
import { AidtEntityId, operations, SaveInput, isStageRequestTooLarge, isAidtConfirmedHmwSource, readIdeaHmwSource, type SaveStageInput, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { authorize } from "../identity/authorize";
import { discloseDecided, isDisclosed, type Guarded } from "../security/permission-filter";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import type { AidtStageRepository, StageActor, StageTransaction } from "./ports";
import { aidtEntityThreadId, aidtSavedEntityTitle, isAidtPrototypeEntityArchived } from "./entity-thread";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import { readAidtDefinitionEvidenceRevision } from "@repo/contracts/aidt-workshop/aidt-definition";
import { confirmAidtBrainstormCompletion, readAidtBrainstormSelectionForSession, readAidtConfirmedBrainstormRounds, validateAidtGuidedBrainstormTransition } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { AIDT_IDEA_CLASSIFICATION_FIELDS } from "@repo/contracts/aidt-workshop/aidt-idea-classification";
import { readAidtIdeaDirectory, readAidtIdeaHandoff } from "@repo/contracts/aidt-workshop/aidt-idea-handoff";
import { readAidtPrototypeEntityDraft } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";
import { changedPrototypeEntities, requireCurrentPrototypeSource, requirePrototypeVersion } from "./prototype";
function withoutGuideExchanges({exchanges: _legacyHistory, ...state}: AidtGuideState): AidtGuideState {
  return state;
}
function unwrap<T>(value:Guarded<T>,decision:PermissionDecision):T { const out=discloseDecided(value,decision); if(!isDisclosed(out)) throw new AidtStageError("AIDT_STAGE_NOT_FOUND"); return out.payload; }
async function linkedPrototypeOwner(tx: StageTransaction, decision: PermissionDecision, designId: string) {
  if (!tx.linkedPrototypeDesign) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
  const design = unwrap(await tx.linkedPrototypeDesign(designId), decision);
  if (!design) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
  return design.ownerId;
}
async function getPrototypeDefinition(tx: StageTransaction, decision: PermissionDecision, current: SharedStageValue | undefined, revision: number) {
  if (current?.revision === revision) return current;
  if (!tx.revision) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
  return unwrap(await tx.revision(3, revision), decision);
}
async function visibleStage(tx: StageTransaction, decision: PermissionDecision, row: SharedStageValue, latest: SharedStageValue | null) {
  const visible = await discloseGuideStage(tx, row, latest);
  const { reports, summaryReport } = row.content;
  if (!reports && !summaryReport) return visible;
  const cache = new Map<string, boolean>();
  const safe = async (report: NonNullable<typeof summaryReport>) => {
    for (const ref of report.sourceStageRevisions.filter(source => source.stageId === 2 || source.stageId === 6)) {
      const key = JSON.stringify(ref);
      if (!cache.has(key)) {
        const head = ref.stageId === row.stageId ? latest : unwrap(await tx.current(ref.stageId), decision);
        const source = head?.revision === ref.revision ? head : tx.revision ? unwrap(await tx.revision(ref.stageId,ref.revision), decision) : null;
        cache.set(key, !!source && await discloseGuideStage(tx,source,head) === source);
      }
      if (!cache.get(key)) return false;
    }
    return true;
  };
  const content = { ...visible.content };
  if (summaryReport && !await safe(summaryReport)) delete content.summaryReport;
  if (reports) {
    content.reports = { ...reports };
    for (const [id, report] of Object.entries(reports)) if (!await safe(report)) delete content.reports[id];
  }
  return { ...visible, content };
}
/** Stable key for normalized contract values; key order cannot break retry identity. */
export function stageRequestKey(value:unknown):string {
  if(Array.isArray(value)) return `[${value.map(stageRequestKey).join(",")}]`;
  if(value!==null && typeof value==="object") return `{${Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${JSON.stringify(k)}:${stageRequestKey(v)}`).join(",")}}`;
  return JSON.stringify(value);
}

const ideaHandoffFields = ["ideaHmwSource", "ideaHandoffIds", "ideaSheetIds", AIDT_BRAINSTORM_SELECTION_FIELD,
  ...Object.values(AIDT_IDEA_CLASSIFICATION_FIELDS)];

function guidedChanges(input: SaveStageInput, current: SharedStageValue | null) {
  const next = input.content.draft;
  const prior = current?.content.draft;
  const { fields } = next;
  const previousFields = prior?.fields ?? {};
  const changedKeys = Array.from(new Set([...Object.keys(fields), ...Object.keys(previousFields)]))
    .filter(key => fields[key] !== previousFields[key]);
  const handoffChanged = ideaHandoffFields.some(key => changedKeys.includes(key));
  const currentSelection = readAidtBrainstormSelection(next);
  const previousSelection = prior && readAidtBrainstormSelection(prior);
  const handoffOwner = currentSelection?.session.id ?? previousSelection?.session.id;
  const nextIdeas = new Map(next.ideas.map(idea => [idea.id, idea]));
  const previousIdeas = new Map(prior?.ideas.map(idea => [idea.id, idea]));
  const nextArchived = new Set(readAidtIdeaDirectory(next).filter(idea => idea.archived).map(idea => idea.id));
  const previousArchived = new Set(prior && readAidtIdeaDirectory(prior).filter(idea => idea.archived).map(idea => idea.id));
  const metadataKeys = new Set<string>();
  const activity = readAidtBrainstorms(fields).filter(session => {
    if (!session.guided) return false;
    const key = AIDT_BRAINSTORM_PREFIX + session.id;
    const previous = readAidtBrainstorm(previousFields, session.id);
    const sameSession = previous && (!previous.archived || session.archived)
      && stageRequestKey({ ...previous, title: session.title, archived: session.archived }) === stageRequestKey(session);
    if (!sameSession) return true;
    metadataKeys.add(key);
    metadataKeys.add(`cardTags:${session.id}`);
    return changedKeys.includes(aidtBrainstormRoundSelectionKey(session.id))
      || changedKeys.includes(aidtBrainstormRoundCompletionKey(session.id))
      || (handoffChanged && handoffOwner === session.id)
      || session.candidates.some(id => nextArchived.has(id) !== previousArchived.has(id)
        || stageRequestKey(nextIdeas.get(id)) !== stageRequestKey(previousIdeas.get(id))
        || changedKeys.some(key => key.startsWith("idea") && key.endsWith(`:${id}`)));
  });
  const metadataOnly = Boolean(prior && changedKeys.length && !activity.length
    && changedKeys.every(key => metadataKeys.has(key))
    && stageRequestKey({ ...next, fields: previousFields }) === stageRequestKey(prior)
    && stageRequestKey(input.sourceStageRevisions) === stageRequestKey(current?.sourceStageRevisions));
  return { activity, metadataOnly, handoffChanged, previousSelection };
}

function validateGuidedRoundRecords(input: SaveStageInput, current: SharedStageValue | null, id: string) {
  const next = input.content.draft;
  const prior = current?.content.draft;
  const previous = prior && readAidtBrainstorm(prior.fields, id);
  const selectionKey = aidtBrainstormRoundSelectionKey(id);
  const completionKey = aidtBrainstormRoundCompletionKey(id);
  const selected = readAidtBrainstormSelectionForSession(next, id);
  const global = readAidtBrainstormSelection(next);
  const selectionChanged = next.fields[selectionKey] !== prior?.fields[selectionKey];
  if (selectionChanged && (!selected || previous?.archived || previous?.guided?.phase !== "selecting")) {
    throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  if (global?.session.id === id && (!selected || global.selectedIds[0] !== selected.selectedIds[0])) {
    throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  if (next.fields[completionKey] === prior?.fields[completionKey]) return;
  const saved = readAidtBrainstormRoundCompletion(next.fields, id);
  const confirmed = prior && !selectionChanged && saved
    ? confirmAidtBrainstormCompletion(prior, id, saved.sheets.map(sheet => sheet.id), input.projectId) : null;
  if (!saved || !confirmed || confirmed === prior || confirmed.fields[completionKey] !== next.fields[completionKey]) {
    throw new AidtStageError("AIDT_STAGE_INVALID");
  }
}
export class AidtStagesService {
  constructor(private readonly repo:AidtStageRepository,private readonly enabled:()=>boolean=()=>false,
    private readonly interpret?: GuideDialogueInterpreter) {}
  private async access<T>(actor:StageActor,write:boolean,fn:(tx:StageTransaction,d:PermissionDecision)=>Promise<T>):Promise<T> {
    if(!this.enabled()) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
    try { return await this.repo.inProject(actor,async tx=>{
      if(!tx.project?.aidt) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      // Explicit membership: an organization administrator's observer fallback is not a group membership.
      const workshop=await tx.identity.findProjectMembership(actor.userId,actor.projectId,actor.orgId);
      const general=workshop===null?await tx.identity.findNonWorkshopStanding(actor.userId,actor.projectId,actor.orgId):null;
      if(workshop===null && general?.memberRole==null) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      const auth={repo:tx.identity,ids:{next:()=>randomUUID()}};
      const read=await authorize(auth,{...actor,object:{kind:"project",id:actor.projectId},action:"read.published"});
      if(!read.allowed) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      if(write) {
        const allowed=await authorize(auth,{...actor,object:{kind:"project",id:actor.projectId},action:"content.renameFile"});
        if(!allowed.allowed || tx.project.status!=="active" || tx.project.orgStatus!=="active") throw new AidtStageError("AIDT_STAGE_READONLY");
      }
      return fn(tx,read);
    }); } catch(e) { if(e instanceof AidtStageError) throw e; throw new AidtStageError("AIDT_STAGE_UNAVAILABLE"); }
  }
  outputEdits(actor: StageActor, target: AidtOutputEditTarget, command?: AidtOutputEditCommand) {
    if (target.projectId !== actor.projectId || !AidtOutputEditTarget.safeParse(target).success
      || (command && !AidtOutputEditCommand.safeParse(command).success)) throw new AidtStageError("AIDT_STAGE_INVALID");
    return this.access(actor, !!command, (tx, decision) => useOutputEdits(tx, row => unwrap(row, decision), target, command));
  }
  async guide(actor: StageActor, stageId: AidtGuideStage, entityId?: string, raw?: AidtGuideCommand) {
    const parsed = raw === undefined ? undefined : AidtGuideCommand.safeParse(raw);
    if (parsed && !parsed.success) throw new AidtStageError("AIDT_STAGE_INVALID");
    return this.executeGuide(actor, stageId, entityId, parsed?.data);
  }
  async guideNativeContext(actor: StageActor, stageId: AidtGuideStage, entityId: string) {
    let fields: AidtGuideField[] = [];
    const state = await this.access(actor, false, (tx, decision) => useAidtGuide(tx, row => unwrap(row, decision),
      actor, stageId, entityId, undefined, undefined, available => { fields = available; }));
    return { state: withoutGuideExchanges(state), fields };
  }
  guideNative(actor: StageActor, stageId: AidtGuideStage, entityId: string, raw: AidtNativeGuideTurn) {
    const parsed = AidtNativeGuideTurn.safeParse(raw);
    if (!parsed.success) throw new AidtStageError("AIDT_STAGE_INVALID");
    const turn = parsed.data;
    return this.executeGuide(actor, stageId, entityId, {action:"message", value:turn.message,
      operationId:turn.operationId, expectedRevision:turn.expectedRevision, expectedArtifactRevision:turn.expectedArtifactRevision}, turn).then(withoutGuideExchanges);
  }
  private async executeGuide(actor: StageActor, stageId: AidtGuideStage, entityId?: string, command?: AidtGuideCommand, native?: AidtNativeGuideTurn) {
    const accessGuide = (dialogue?: Parameters<typeof useAidtGuide>[6]) => this.access(actor, command !== undefined, async (tx, decision) => {
      // Guide approval writes preparation fields independently of the native artifact save.
      // Give that write the same live idea and linked Design checks inside the project transaction.
      if (stageId === 5 && entityId !== undefined && command) {
        if (!AidtEntityId.safeParse(entityId).success) throw new AidtStageError("AIDT_STAGE_INVALID");
        const stage = unwrap(await tx.current(5), decision);
        const draft = stage && readAidtPrototypeEntityDraft(stage.content.draft, entityId);
        if (!draft || draft.fields.prototypeArchived === "true") throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
        await linkedPrototypeOwner(tx, decision, entityId);
        const ideas = unwrap(await tx.current(4), decision);
        if (!ideas || !stage?.sourceStageRevisions.some(ref => ref.stageId === 4 && ref.revision === ideas.revision)) {
          throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
        }
        await requireCurrentPrototypeSource(draft, ideas, revision => getPrototypeDefinition(tx, decision, undefined, revision));
      }
      return useAidtGuide(tx, row => unwrap(row, decision), actor, stageId, entityId, command, dialogue);
    });
    if (native) return accessGuide({ native, result:native.interpreted });
    if (command?.action === "message") {
      let snapshot: { context: GuideDialogueContext; version: string } | undefined;
      const current = await accessGuide({ prepare(context, version) { snapshot = { context, version }; } });
      if (!snapshot) return current; // Already committed operation; replay without another model call.
      const { context, version } = snapshot;
      const skip = context.stageId === 1 && problemGuideInstruction(context.message) === "skip";
      const roundAction = roundInstruction(context.message);
      if (roundAction && (roundAction !== "inferMissing" || current.round)) {
        return accessGuide({version, result:{ intent:"clarify", answers:[], reply:"请核对本轮讨论。", roundAction }});
      }
      const result = (skip ? skippedProblemQuestion(context) : explicitInterviewTurn(context)) ?? await this.interpret?.(actor, context).catch(error => {
        rethrowCreditConsumption(error);
        throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
      });
      if (!result) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
      return accessGuide({ version, result });
    }
    return accessGuide();
  }
  nativeInterviewDocument(actor: StageActor, entityId: string, clientMessageId: string) {
    return this.access(actor, false, async (tx, decision) => {
      const fields = unwrap(await tx.current(2), decision)?.content.draft.fields;
      const card = fields && readAidtInterviews(fields).find(item => item.id === entityId);
      const result = fields && card?.guideConfirmed && card.consent?.notes && fields["interviewArchived:" + entityId] !== "true"
        && await tx.evidence?.nativeDocument?.(entityId, clientMessageId);
      if (!result) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      return result;
    });
  }
  nativeInterviewTranscript(actor: StageActor, entityId: string) {
    return this.access(actor, false, async (tx, decision) => {
      const stage = unwrap(await tx.current(2), decision);
      const fields = stage?.content.draft.fields;
      const pin = fields && readAidtInterviewTranscript(fields, entityId)?.nativeAudio;
      const text = pin && fields && interviewAudioText(fields, entityId, actor.projectId)
        && await tx.evidence?.nativeTranscript?.(entityId, pin);
      if (!text) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      return { text, name:pin!.name, hash:pin!.transcriptHash };
    });
  }
  intake(actor: StageActor, raw: { stageId: number; entityId: string }) {
    const input = operations.intake.in.safeParse({ ...raw, projectId: actor.projectId });
    if (!input.success) throw new AidtStageError("AIDT_STAGE_INVALID");
    const { stageId, entityId } = input.data;
    return this.access(actor, false, async (tx, decision) => {
      const stage = unwrap(await tx.current(stageId), decision);
      if (!stage || (stageId !== 5 && !aidtSavedEntityTitle(stage, entityId, "stage"))) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      const sources: Record<number, SharedStageValue> = {};
      for (let id = 1; id < stageId; id++) {
        const previous = unwrap(await tx.current(id), decision);
        if (previous) sources[id] = previous;
      }
      if (stageId > 1) {
        const { unlocked } = await projectWorkshopProgress(tx, row => unwrap(row, decision), sources);
        if (!unlocked.has(stageId)) throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
      }
      if (stageId === 3) {
        const evidenceRevision = readAidtDefinitionEvidenceRevision(stage.content.draft.fields);
        if ((evidenceRevision !== null && evidenceRevision !== sources[2]?.revision)
          || stage.sourceStageRevisions.some(source => source.revision !== sources[source.stageId]?.revision)) {
          throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
        }
      }
      if (stageId === 4) {
        const session = readAidtBrainstorm(stage.content.draft.fields, entityId);
        if (!session?.guided) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
        const source = sources[3];
        if (!source || !isAidtConfirmedHmwSource(source, session.source)
          || stage.sourceStageRevisions.some(ref => ref.revision !== sources[ref.stageId]?.revision)) {
          throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
        }
      }
      if (stageId === 5) {
        const draft = readAidtPrototypeEntityDraft(stage.content.draft, entityId);
        if (!draft || draft.fields.prototypeArchived === "true") throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
        await linkedPrototypeOwner(tx, decision, entityId);
        if (!stage.sourceStageRevisions.some(ref => ref.stageId === 4)
          || stage.sourceStageRevisions.some(ref => ref.revision !== sources[ref.stageId]?.revision)) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
        await requireCurrentPrototypeSource(draft, sources[4], revision => getPrototypeDefinition(tx, decision, sources[3], revision));
      }
      if (!tx.intakeTurns) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
      const threadId = aidtEntityThreadId(actor, stageId, entityId, "stage");
      const turns = unwrap(tx.intakeTurns(threadId, stageId, entityId, stageId >= 4 ? stage.revision : undefined), decision);
      return readAidtStageIntake(await visibleStage(tx,decision,stage,stage), entityId, turns,
        sources[2] && await visibleStage(tx,decision,sources[2],sources[2]));
    });
  }
  cardTimer(actor: StageActor, stageId: number, entityId: string, command?: AidtTimerAction) {
    return this.access(actor, false, async (tx, decision) => {
      const saved = unwrap(await tx.current(stageId), decision);
      const design = stageId === 5 && tx.projectResources
        ? unwrap(await tx.projectResources(), decision)?.some(resource => resource.kind === "design" && resource.id === entityId && resource.status !== "archived")
        : false;
      if ((stageId === 5 && isAidtPrototypeEntityArchived(saved, entityId))
        || (!design && aidtSavedEntityTitle(saved, entityId, "stage") === null)) {
        throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      }
      const canControl = tx.project?.status === "active" && tx.project.orgStatus === "active";
      if (command && !canControl) throw new AidtStageError("AIDT_STAGE_READONLY");
      if (!tx.timer || !tx.saveTimer) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
      const { timer, nowMs } = await tx.timer(stageId, entityId);
      const session = stageId === 4 && saved ? readAidtBrainstorm(saved.content.draft.fields, entityId) : null;
      const guided = session?.guided;
      if (session && guided && command && command.action !== "close") {
        const definition = unwrap(await tx.current(3), decision);
        if (!isAidtConfirmedHmwSource(definition, session.source)
          || !saved?.sourceStageRevisions.some(ref => ref.stageId === 3 && ref.revision === session.source.revision)) {
          throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
        }
      }
      if (guided && command?.action === "start"
        && (guided.phase !== "sketching" || command.durationMs !== AIDT_CRAZY_EIGHTS_DURATION_MS)) {
        throw new AidtStageError("AIDT_STAGE_INVALID");
      }
      if (guided && command?.action === "add") throw new AidtStageError("AIDT_STAGE_INVALID");
      const next = command ? transitionAidtTimer(timer, command, nowMs) : timer;
      if (next !== timer) await tx.saveTimer(stageId, entityId, next);
      return { timer: next, nowMs, canControl };
    });
  }
  async entityThread(actor: StageActor, raw: { stageId: number; entityId: string; purpose: "stage" | "report" }) {
    const parsed = operations.entityThread.in.safeParse({ ...raw, projectId: actor.projectId });
    if (!parsed.success) throw new AidtStageError("AIDT_STAGE_INVALID");
    const { stageId, entityId, purpose } = parsed.data;
    return this.access(actor, true, async (tx, decision) => {
      if (!tx.ensureEntityThread) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
      const design = stageId === 5 && tx.projectResources
        ? unwrap(await tx.projectResources(), decision)?.find(resource => resource.kind === "design" && resource.id === entityId && resource.status !== "archived")
        : undefined;
      const saved = unwrap(await tx.current(stageId), decision);
      if (stageId === 5 && isAidtPrototypeEntityArchived(saved, entityId)) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      const title = design ? design.title.trim().slice(0, 200) || "原型"
        : aidtSavedEntityTitle(saved, entityId, purpose);
      if (title === null) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      const threadId = aidtEntityThreadId(actor, stageId, entityId, purpose);
      return unwrap(await tx.ensureEntityThread(threadId, title, stageId === 2 && purpose === "stage", stageId === 2 && purpose === "stage" ? entityId : undefined), decision);
    });
  }
  assertPrototypeDesignLinked(actor: StageActor, designId: string) {
    return this.access(actor, false, async (tx, decision) => {
      await linkedPrototypeOwner(tx, decision, designId);
    });
  }
  get(actor:StageActor,stageId:number) { const input=operations.get.in.safeParse({projectId:actor.projectId,stageId}); if(!input.success) throw new AidtStageError("AIDT_STAGE_INVALID"); return this.access(actor,false,async(tx,d)=>{const row=unwrap(await tx.current(stageId),d);return {stage:row && await visibleStage(tx,d,row,row)};}); }
  getRevision(actor:StageActor,stageId:number,revision:number, requireFullDisclosure = false) {
    if(!operations.get.in.safeParse({projectId:actor.projectId,stageId}).success || !Number.isSafeInteger(revision) || revision<1 || revision>2147483647) throw new AidtStageError("AIDT_STAGE_INVALID");
    return this.access(actor,false,async(tx,d)=>{
      if(!tx.revision) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
      const stage=unwrap(await tx.revision(stageId,revision),d);
      if(stage && (stage.projectId!==actor.projectId || stage.stageId!==stageId || stage.revision!==revision)) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      const visible = stage && await visibleStage(tx,d,stage,unwrap(await tx.current(stageId),d));
      if (requireFullDisclosure && stageRequestKey(stage?.content) !== stageRequestKey(visible?.content)) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      return {stage:visible};
    });
  }
  list(actor: StageActor) {
    return this.access(actor, false, async (tx, decision) => {
      const ids = [1, 2, 3, 4, 5, 6];
      const stages: Record<number, SharedStageValue> = {};
      for (const stageId of ids) {
        const stage = unwrap(await tx.current(stageId), decision);
        if (stage) stages[stageId] = stage;
      }
      const { completed, unlocked, pending, heads } = await projectWorkshopProgress(tx, row => unwrap(row, decision), stages);
      const primary = stages[6]?.content.reports?.["group-report"] ?? stages[6]?.content.summaryReport;
      const currentReport = primary?.confirmedAtRevision && primary.sourceStageRevisions.length === 6 && primary.sourceStageRevisions.every(ref =>
        ref.stageId === 6 || stages[ref.stageId]?.revision === ref.revision);
      let reportConfirmed = false;
      if (currentReport && unlocked.has(7) && !pending.some(head => head.stageId === 7 && head.entityId === "group-report")) {
        const source = primary.sourceStageRevisions.find(ref => ref.stageId === 6);
        const six = stages[6]!;
        const bound = source?.revision === six.revision ? six
          : source && tx.revision && unwrap(await tx.revision(6, source.revision), decision);
        reportConfirmed = !!bound && stageRequestKey(bound.content.draft) === stageRequestKey(six.content.draft);
        if (reportConfirmed && tx.guide?.legacy && !heads.some(head => head.stageId === 7 && head.entityId === "group-report")) {
          const legacy = unwrap(await tx.guide.legacy(6), decision);
          reportConfirmed = stageRequestKey(legacy?.content.reports?.["group-report"] ?? legacy?.content.summaryReport) === stageRequestKey(primary);
        }
      }
      return {
        reportConfirmed, reportUnlocked: unlocked.has(7),
        items: ids.map(stageId => {
          const stage = stages[stageId];
          return {
            stageId,
            revision: stage?.revision ?? 0,
            updatedBy: stage?.updatedBy ?? null,
            updatedAt: stage?.updatedAt ?? null,
            confirmed: completed.has(stageId),
            unlocked: unlocked.has(stageId),
          };
        }),
      };
    });
  }
  history(actor:StageActor,stageId:number,beforeRevision?:number,limit=20) {
    const parsed=operations.history.in.safeParse({projectId:actor.projectId,stageId,beforeRevision,limit}); if(!parsed.success) throw new AidtStageError("AIDT_STAGE_INVALID");
    return this.access(actor,false,async(tx,d)=>{const rows=unwrap(await tx.history(stageId,beforeRevision,limit+1),d); const latest=unwrap(await tx.current(stageId),d);const items=await Promise.all(rows.slice(0,limit).map(row=>visibleStage(tx,d,row,latest)));return {items,nextBeforeRevision:rows.length>limit?items.at(-1)!.revision:null};});
  }
  saveWorkshopStage(actor: StageActor, input: SaveStageInput) {
    return this.save(actor, input, true);
  }

  save(actor:StageActor,raw:SaveStageInput, ordered = false, trustedAudioCard?: string) {
    if(isStageRequestTooLarge(raw)) throw new AidtStageError("AIDT_STAGE_TOO_LARGE");
    const parsed=SaveInput.safeParse({...raw,projectId:actor.projectId}); if(!parsed.success) throw new AidtStageError("AIDT_STAGE_INVALID");
    let input=parsed.data; const key=stageRequestKey(input);
    const report = input.content.summaryReport;
    const previousReport = (current: SharedStageValue | null) => input.reportEntityId
      ? current?.content.reports?.[input.reportEntityId]
      : current?.content.summaryReport;
    const writesReport = (current: SharedStageValue | null) => Boolean(
      report && stageRequestKey(report) !== stageRequestKey(previousReport(current)),
    );
    let guided: ReturnType<typeof guidedChanges> | undefined;
    let prototypes: ReturnType<typeof changedPrototypeEntities> = [];
    const stages: Record<number, SharedStageValue> = {};
    let hasRedactedDraft = false;
    return this.access(actor,true,(tx,d)=>runAidtStageSave({
      readReceipt: async () => {
        const receipt = unwrap(await tx.receipt(input.operationId), d);
        if (!receipt) return null;
        if (receipt.requestKey !== key) throw new AidtStageError("AIDT_STAGE_OPERATION_CONFLICT");
        return { stage: await visibleStage(tx,d, receipt.stage, unwrap(await tx.current(input.stageId), d)), replayed: true };
      },
      readCurrent: async () => {
        const current = unwrap(await tx.current(input.stageId), d);
        if ((current?.revision ?? 0) !== input.expectedRevision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT", current && await visibleStage(tx,d,current,current));
        if (current && (input.stageId === 2 || input.stageId === 6)) {
          const visible = await visibleStage(tx,d,current,current);
          hasRedactedDraft = visible.content.draft !== current.content.draft;
          const draft = await reconcileGuideDraft(tx,current,visible,input.content.draft);
          if (report && previousReport(current) && !previousReport(visible)) throw new AidtStageError("AIDT_STAGE_READONLY");
          input = { ...input, content: { ...input.content, draft } };
          if (isStageRequestTooLarge(input)) throw new AidtStageError("AIDT_STAGE_TOO_LARGE");
        }
        if (input.stageId === 2) {
          const fields = input.content.draft.fields;
          for (const card of readAidtInterviews(fields)) {
            const transcript = readAidtInterviewTranscript(fields, card.id);
            if (transcript?.pasted && fields["interviewTranscript:" + card.id] !== current?.content.draft.fields["interviewTranscript:" + card.id]) {
              const source = readAidtInterviewMaterials(fields, card.id, actor.projectId).find(item => item.key === transcript.sourceKey);
              if (!source || !interviewDocumentText(fields, card.id) || transcript.nativeDocument || transcript.nativeAudio
                || !await tx.evidence?.readableFile(source.reference, transcript.text)) throw new AidtStageError("AIDT_STAGE_INVALID");
            }
            if (transcript?.nativeDocument && fields["interviewTranscript:" + card.id] !== current?.content.draft.fields["interviewTranscript:" + card.id]) {
              const pin = transcript.nativeDocument;
              const source = await tx.evidence?.nativeDocument?.(card.id, pin.clientMessageId, pin.attachmentId);
              if (!source || source.pin.name !== pin.name || !interviewDocumentText(fields, card.id)
                || !source.text.includes(transcript.text) || transcript.nativeAudio) throw new AidtStageError("AIDT_STAGE_INVALID");
            }
            if (!transcript?.nativeAudio) continue;
            if (card.id === trustedAudioCard) {
              const text = await tx.evidence?.nativeTranscript?.(card.id, transcript.nativeAudio);
              if (!text || !interviewAudioText(fields, card.id, actor.projectId) || !text.includes(transcript.text))
                throw new AidtStageError("AIDT_STAGE_INVALID");
              continue;
            }
            const stored = current?.content.draft.fields;
            if (!stored || ["interviewTranscript:" + card.id].some(key => stored[key] !== fields[key]))
              throw new AidtStageError("AIDT_STAGE_READONLY");
          }
        }
        return current;
      },
      validatePrerequisites: async current => {
        guided = input.stageId === 4 ? guidedChanges(input, current) : undefined;
        if (input.stageId === 5) prototypes = changedPrototypeEntities(input.content.draft, current?.content.draft);
        if (guided?.metadataOnly || (!ordered && !guided?.activity.length && !prototypes.length)) return;
        const candidateReport = report && writesReport(current) ? report : undefined;
        const target = candidateReport ? 7 : input.stageId;
        if (target === 1) return;
        for (let id = 1; id < target; id++) {
          const stage = id === input.stageId ? current : unwrap(await tx.current(id), d);
          if (stage) stages[id] = stage;
        }
        const { unlocked } = await projectWorkshopProgress(tx, row => unwrap(row, d), stages);
        if (!unlocked.has(target)) throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
        const references = candidateReport?.sourceStageRevisions ?? input.sourceStageRevisions;
        if (!candidateReport && !references.some(ref => ref.stageId === target - 1)) {
          throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
        }
        if (candidateReport && references.length !== target - 1) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
        for (const reference of references) {
          const stage = stages[reference.stageId];
          if (stage?.revision === reference.revision) continue;
          // Report saves advance the stage-six revision without changing the learning record.
          if (candidateReport && stage?.stageId === 6 && tx.revision
            && previousReport(current)?.sourceStageRevisions.some(ref => ref.stageId === 6 && ref.revision === reference.revision)) {
            const source = unwrap(await tx.revision(6, reference.revision), d);
            if (source && stageRequestKey(source.content.draft) === stageRequestKey(stage.content.draft)
              && stageRequestKey(source.sourceStageRevisions) === stageRequestKey(stage.sourceStageRevisions)) continue;
          }
          throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
        }
        const definition = stages[3];
        if (guided?.activity.some(session => !definition || !isAidtConfirmedHmwSource(definition, session.source))) {
          throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
        }
      },
      validateSources: async () => {
        for(const source of input.sourceStageRevisions) if(!await tx.hasRevision(source.stageId,source.revision)) throw new AidtStageError("AIDT_STAGE_INVALID");
      },
      validateContent: async current => {
        for (const { id, draft, confirms, selectsVersion } of prototypes) {
          const owner = await linkedPrototypeOwner(tx, d, id);
          await requireCurrentPrototypeSource(draft, stages[4], revision => getPrototypeDefinition(tx, d, stages[3], revision));
          if (confirms || selectsVersion) {
            if (owner !== actor.userId) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
            if (!tx.prototypeVersion) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
            if (draft.fields.studioSelectedVersion) {
              const materials = readAidtGuideMaterials(current, 5, id);
              if (!materials.purpose || !materials.visualBrief || materials.purpose !== draft.fields.situation ||
                  materials.visualBrief !== draft.fields.requirements) throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
            }
            const readVersion = tx.prototypeVersion;
            await requirePrototypeVersion(draft, actor.projectId, id, confirms, async versionId => unwrap(await readVersion(id, versionId), d));
          }
        }
        if (input.stageId === 4) {
          const { fields, ideas } = input.content.draft;
          const definitions = new Map<number, SharedStageValue>();
          const getDefinition = async (revision: number) => {
            const cached = definitions.get(revision);
            if (cached) return cached;
            if (!tx.revision) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
            const source = unwrap(await tx.revision(3, revision), d);
            if (!source || source.projectId !== actor.projectId || source.stageId !== 3 || source.revision !== revision) throw new AidtStageError("AIDT_STAGE_INVALID");
            definitions.set(revision, source);
            return source;
          };
          const sessions = readAidtBrainstorms(fields);
          const prior = current?.content.draft.fields ?? {};
          const candidateIds = sessions.flatMap(session => session.candidates);
          if (Object.keys(fields).filter(key => key.startsWith(AIDT_BRAINSTORM_PREFIX)).length !== sessions.length
            || Object.keys(prior).some(key => key.startsWith(AIDT_BRAINSTORM_PREFIX) && !fields[key])
            || new Set(candidateIds).size !== candidateIds.length
            || candidateIds.some(id => !ideas.some(idea => idea.id === id))
            || fields[AIDT_BRAINSTORM_SELECTION_FIELD] && !readAidtBrainstormSelection(input.content.draft)) throw new AidtStageError("AIDT_STAGE_INVALID");
          for (const session of sessions) {
            const existing = readAidtBrainstorm(prior, session.id);
            if (existing) {
              if (stageRequestKey(existing.source) !== stageRequestKey(session.source)
                || existing.method !== session.method || existing.count !== session.count
                || !existing.candidates.every((id, index) => session.candidates[index] === id)) throw new AidtStageError("AIDT_STAGE_INVALID");
            } else {
              const definition = await getDefinition(session.source.revision);
              if (!isAidtConfirmedHmwSource(definition, session.source)) throw new AidtStageError("AIDT_STAGE_INVALID");
            }
            if (session.guided) {
              if (!validateAidtGuidedBrainstormTransition(current?.content.draft, input.content.draft, session)) throw new AidtStageError("AIDT_STAGE_INVALID");
              if (existing?.guided?.phase === "sketching" && session.guided.phase === "sharing"
                && !(await tx.timer?.(4, session.id))?.timer) throw new AidtStageError("AIDT_STAGE_INVALID");
              validateGuidedRoundRecords(input, current, session.id);
            }
          }
          const ideaIds = new Set(ideas.map(idea => idea.id));
          for (const [key, value] of Object.entries(fields)) {
            if (!key.startsWith("ideaHmwSource:")) continue;
            const source = readIdeaHmwSource(value);
            if (!source || !ideaIds.has(key.slice("ideaHmwSource:".length))) throw new AidtStageError("AIDT_STAGE_INVALID");
            const definition = await getDefinition(source.revision);
            if (!isAidtConfirmedHmwSource(definition, source)) throw new AidtStageError("AIDT_STAGE_INVALID");
          }
          if (fields.ideaHmwSource) {
            const hmw = readIdeaHmwSource(fields.ideaHmwSource);
            const reference = input.sourceStageRevisions.find(source => source.stageId === 3);
            if (!hmw || !reference) throw new AidtStageError("AIDT_STAGE_INVALID");
            const definition = await getDefinition(hmw.revision);
            const historical = definition.content.draft.fields;
            const confirmed = isAidtConfirmedHmwSource(definition, hmw);
            if (!confirmed && (historical.definitionHmwId !== hmw.id || historical.hmw?.trim() !== hmw.text)) throw new AidtStageError("AIDT_STAGE_INVALID");
            if (reference.revision !== hmw.revision) {
              // A newer guided round may carry the saved selection, including an unfinished shortlist.
              const previous = current?.content.draft;
              if (!guided || !previous || guided.handoffChanged) throw new AidtStageError("AIDT_STAGE_INVALID");
              const selection = guided.previousSelection;
              const owner = selection?.session;
              const validPriorHandoff = owner?.guided
                ? confirmed && readAidtBrainstormSelectionForSession(previous, owner.id)?.selectedIds[0] === selection?.selectedIds[0]
                : owner
                  ? readAidtConfirmedBrainstormRounds(previous, input.projectId, { sessionId: owner.id, includeArchived: true })
                    .some(round => round.selectedIds[0] === selection?.selectedIds[0])
                  : Boolean(readAidtIdeaHandoff(previous, input.projectId));
              if (!validPriorHandoff) throw new AidtStageError("AIDT_STAGE_INVALID");
              if (!guided.metadataOnly) {
                const latest = unwrap(await tx.current(3), d);
                if (latest?.revision !== reference.revision || !sessions.some(session => session.guided && !session.archived
                  && isAidtConfirmedHmwSource(latest, session.source))) throw new AidtStageError("AIDT_STAGE_INVALID");
              }
            }
          }
        }

        if (input.stageId === 6) await validateGuideTestReferences(tx, row => unwrap(row, d), current, input.content.draft);
        for(const idea of input.content.draft.ideas) if(idea.imageAttachment && !await tx.hasImageAttachment(idea.imageAttachment)) throw new AidtStageError("AIDT_STAGE_INVALID");
        for(const card of input.content.draft.discoveryCards??[]) if(card.photoAttachment && !await tx.hasImageAttachment(card.photoAttachment)) throw new AidtStageError("AIDT_STAGE_INVALID");
      },
      validateReport: async current => {
        // Renaming, tagging or archiving a saved round leaves its immutable confirmation and handoff intact.
        if (tx.guide && !guided?.metadataOnly) {
          const heads = unwrap(await tx.guide.heads(), d);
          const target = report && writesReport(current) ? 7 : input.stageId;
          const relevant = heads.filter(head => head.stageId === target && (target !== 7 || head.entityId === (input.reportEntityId ?? "group-report")));
          if (relevant.length || tx.guide.legacy) {
            const candidate: SharedStageValue = { projectId: actor.projectId, stageId: input.stageId, revision: input.expectedRevision + 1,
              content: { ...current?.content, ...input.content }, sourceStageRevisions: input.sourceStageRevisions, updatedBy: actor.userId, updatedAt: new Date().toISOString() };
            const stages: Record<number, SharedStageValue> = { [input.stageId]: candidate };
            for (let id = 1; id < input.stageId; id++) {
              const stage = unwrap(await tx.current(id), d);
              if (stage) stages[id] = stage;
            }
            const final = target === 7 ? !!report?.confirmedAtRevision
              : await aidtStageHasConfirmation(candidate, stages) && (!current || !await aidtStageHasConfirmation(current, stages)
                || (!hasRedactedDraft && stageRequestKey(candidate.content.draft) !== stageRequestKey(current.content.draft)));
            const blocked = await incompleteGuides(tx, row => unwrap(row, d), stages, relevant, target);
            if (target === 7 && final && !relevant.length && tx.guide.legacy) throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
            if (final && blocked.length) throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
            if (!final && target < 7 && blocked.length) {
              const before = await confirmedScopes(current, stages);
              const after = await confirmedScopes(candidate, stages);
              if (blocked.some(head => after.has(head.entityId) && after.get(head.entityId) !== before.get(head.entityId))) {
                throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
              }
            }
            if (final && target === 7 && !hasAidtReportChapters(report!.markdown)) throw new AidtStageError("AIDT_STAGE_INVALID");
          }
        }
        if ((input.reportEntityId || (ordered && writesReport(current))) && (
          stageRequestKey(input.content.draft) !== stageRequestKey(current?.content.draft ?? { fields: {}, ideas: [], selectedIdeaId: "" })
          || stageRequestKey(input.sourceStageRevisions) !== stageRequestKey(current?.sourceStageRevisions ?? [])
        )) throw new AidtStageError("AIDT_STAGE_INVALID");
        for (const source of report?.sourceStageRevisions ?? []) {
          if (!await tx.hasRevision(source.stageId, source.revision)) throw new AidtStageError("AIDT_STAGE_INVALID");
        }
        if (report?.confirmedAtRevision !== undefined) {
          const savedReport = previousReport(current);
          const carriedForward = stageRequestKey(report) === stageRequestKey(savedReport);
          const explicitlyConfirmed = Boolean(
            savedReport
            && report.markdown.trim()
            && savedReport.confirmedAtRevision === undefined
            && report.confirmedAtRevision === input.expectedRevision + 1
            && report.markdown === savedReport.markdown
            && stageRequestKey(report.sourceStageRevisions) === stageRequestKey(savedReport.sourceStageRevisions)
            && stageRequestKey(input.content.draft) === stageRequestKey(current?.content.draft)
            && stageRequestKey(input.sourceStageRevisions) === stageRequestKey(current?.sourceStageRevisions),
          );
          if (!carriedForward && !explicitlyConfirmed) throw new AidtStageError("AIDT_STAGE_INVALID");
        }
      },
      append: async current => {
        const previousReports = current?.content.reports;
        const savedSummaryReport = current?.content.summaryReport;
        const content = input.reportEntityId && report ? {
          schemaVersion: input.content.schemaVersion,
          draft: input.content.draft,
          ...(savedSummaryReport ? { summaryReport: savedSummaryReport } : {}),
          reports: { ...previousReports, [input.reportEntityId]: report },
        } : {
          ...input.content,
          ...(!report && savedSummaryReport ? { summaryReport: savedSummaryReport } : {}),
          ...(previousReports ? { reports: previousReports } : {}),
        };
        // Only guide transitions write these projections. Old clients omit them and newer
        // clients may echo the current snapshot alongside an ordinary artifact edit.
        if (input.content.guideMaterials && stageRequestKey(input.content.guideMaterials) !== stageRequestKey(current?.content.guideMaterials)
          && (!current || stageRequestKey(input.content.guideMaterials) !== stageRequestKey((await visibleStage(tx,d,current,current)).content.guideMaterials))) {
          throw new AidtStageError("AIDT_STAGE_INVALID");
        }
        if (input.content.guideEvidence && stageRequestKey(input.content.guideEvidence) !== stageRequestKey(current?.content.guideEvidence)) throw new AidtStageError("AIDT_STAGE_INVALID");
        let persisted = { ...content, ...(current?.content.guideMaterials && { guideMaterials: current.content.guideMaterials }),
          ...(current?.content.guideEvidence && { guideEvidence: current.content.guideEvidence }) };
        if (current && input.stageId === 6) persisted = await changeTestGuideBasis(tx,row=>unwrap(row,d),current,persisted);
        const stage: SharedStageValue = unwrap(await tx.append({ ...input, content: persisted }, key), d);
        return { stage: await visibleStage(tx,d,stage,stage), replayed: false };
      },
    }));
  }
}
export const AIDT_STAGES_SERVICE = Symbol("AidtStagesService");

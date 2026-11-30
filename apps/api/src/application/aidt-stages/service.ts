import { readAidtStageIntake, readAidtWorkshopProgress, runAidtStageSave } from "./save-workflow";
import { type AidtTimerAction } from "@repo/contracts/aidt-stages";
import { transitionAidtTimer } from "./timer";
import { AIDT_BRAINSTORM_PREFIX, AIDT_BRAINSTORM_SELECTION_FIELD, readAidtBrainstorm, readAidtBrainstormSelection, readAidtBrainstorms } from "@repo/contracts/aidt-brainstorm";
import { randomUUID } from "node:crypto";
import { operations, SaveInput, isStageRequestTooLarge, isAidtConfirmedHmwSource, readIdeaHmwSource, type SaveStageInput, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { authorize } from "../identity/authorize";
import { discloseDecided, isDisclosed, type Guarded } from "../security/permission-filter";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import type { AidtStageRepository, StageActor, StageTransaction } from "./ports";
import { aidtEntityThreadId, aidtSavedEntityTitle, isAidtPrototypeEntityArchived } from "./entity-thread";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import { readAidtDefinitionEvidenceRevision } from "@repo/contracts/aidt-workshop/aidt-definition";
function unwrap<T>(value:Guarded<T>,decision:PermissionDecision):T { const out=discloseDecided(value,decision); if(!isDisclosed(out)) throw new AidtStageError("AIDT_STAGE_NOT_FOUND"); return out.payload; }
/** Stable key for normalized contract values; key order cannot break retry identity. */
export function stageRequestKey(value:unknown):string {
  if(Array.isArray(value)) return `[${value.map(stageRequestKey).join(",")}]`;
  if(value!==null && typeof value==="object") return `{${Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${JSON.stringify(k)}:${stageRequestKey(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
export class AidtStagesService {
  constructor(private readonly repo:AidtStageRepository,private readonly enabled:()=>boolean=()=>false) {}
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
  intake(actor: StageActor, raw: { stageId: number; entityId: string }) {
    const input = operations.intake.in.safeParse({ ...raw, projectId: actor.projectId });
    if (!input.success) throw new AidtStageError("AIDT_STAGE_INVALID");
    const { stageId, entityId } = input.data;
    return this.access(actor, false, async (tx, decision) => {
      const stage = unwrap(await tx.current(stageId), decision);
      if (!stage || !aidtSavedEntityTitle(stage, entityId, "stage")) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      const sources: Record<number, SharedStageValue> = {};
      for (let id = 1; id < stageId; id++) {
        const previous = unwrap(await tx.current(id), decision);
        if (previous) sources[id] = previous;
      }
      if (stageId > 1) {
        const { unlocked } = await readAidtWorkshopProgress(sources);
        if (!unlocked.has(stageId)) throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
      }
      if (stageId === 3) {
        const evidenceRevision = readAidtDefinitionEvidenceRevision(stage.content.draft.fields);
        if ((evidenceRevision !== null && evidenceRevision !== sources[2]?.revision)
          || stage.sourceStageRevisions.some(source => source.revision !== sources[source.stageId]?.revision)) {
          throw new AidtStageError("AIDT_STAGE_SOURCE_STALE");
        }
      }
      if (!tx.intakeTurns) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
      const threadId = aidtEntityThreadId(actor, stageId, entityId, "stage");
      const turns = unwrap(tx.intakeTurns(threadId, stageId, entityId), decision);
      return readAidtStageIntake(stage, entityId, turns, sources[2]);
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
      return unwrap(await tx.ensureEntityThread(threadId, title, stageId === 2 && purpose === "stage"), decision);
    });
  }
  get(actor:StageActor,stageId:number) { const input=operations.get.in.safeParse({projectId:actor.projectId,stageId}); if(!input.success) throw new AidtStageError("AIDT_STAGE_INVALID"); return this.access(actor,false,async(tx,d)=>({stage:unwrap(await tx.current(stageId),d)})); }
  getRevision(actor:StageActor,stageId:number,revision:number) {
    if(!operations.get.in.safeParse({projectId:actor.projectId,stageId}).success || !Number.isSafeInteger(revision) || revision<1 || revision>2147483647) throw new AidtStageError("AIDT_STAGE_INVALID");
    return this.access(actor,false,async(tx,d)=>{
      if(!tx.revision) throw new AidtStageError("AIDT_STAGE_UNAVAILABLE");
      const stage=unwrap(await tx.revision(stageId,revision),d);
      if(stage && (stage.projectId!==actor.projectId || stage.stageId!==stageId || stage.revision!==revision)) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
      return {stage};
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
      const { completed, unlocked } = await readAidtWorkshopProgress(stages);
      return {
        reportUnlocked: unlocked.has(7),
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
    return this.access(actor,false,async(tx,d)=>{const rows=unwrap(await tx.history(stageId,beforeRevision,limit+1),d); const items=rows.slice(0,limit);return {items,nextBeforeRevision:rows.length>limit?items.at(-1)!.revision:null};});
  }
  saveWorkshopStage(actor: StageActor, input: SaveStageInput) {
    return this.save(actor, input, true);
  }

  save(actor:StageActor,raw:SaveStageInput, ordered = false) {
    if(isStageRequestTooLarge(raw)) throw new AidtStageError("AIDT_STAGE_TOO_LARGE");
    const parsed=SaveInput.safeParse({...raw,projectId:actor.projectId}); if(!parsed.success) throw new AidtStageError("AIDT_STAGE_INVALID");
    const input=parsed.data; const key=stageRequestKey(input);
    const report = input.content.summaryReport;
    const previousReport = (current: SharedStageValue | null) => input.reportEntityId
      ? current?.content.reports?.[input.reportEntityId]
      : current?.content.summaryReport;
    const writesReport = (current: SharedStageValue | null) => Boolean(
      report && stageRequestKey(report) !== stageRequestKey(previousReport(current)),
    );
    return this.access(actor,true,(tx,d)=>runAidtStageSave({
      readReceipt: async () => {
        const receipt = unwrap(await tx.receipt(input.operationId), d);
        if (!receipt) return null;
        if (receipt.requestKey !== key) throw new AidtStageError("AIDT_STAGE_OPERATION_CONFLICT");
        return { stage: receipt.stage, replayed: true };
      },
      readCurrent: async () => {
        const current = unwrap(await tx.current(input.stageId), d);
        if ((current?.revision ?? 0) !== input.expectedRevision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT", current);
        return current;
      },
      validatePrerequisites: async current => {
        if (!ordered) return;
        const candidateReport = report && writesReport(current) ? report : undefined;
        const target = candidateReport ? 7 : input.stageId;
        if (target === 1) return;
        const stages: Record<number, SharedStageValue> = {};
        for (let id = 1; id < target; id++) {
          const stage = id === input.stageId ? current : unwrap(await tx.current(id), d);
          if (stage) stages[id] = stage;
        }
        const { unlocked } = await readAidtWorkshopProgress(stages);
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
      },
      validateSources: async () => {
        for(const source of input.sourceStageRevisions) if(!await tx.hasRevision(source.stageId,source.revision)) throw new AidtStageError("AIDT_STAGE_INVALID");
      },
      validateContent: async current => {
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
            if (!hmw || !input.sourceStageRevisions.some(source => source.stageId === 3 && source.revision === hmw.revision)) throw new AidtStageError("AIDT_STAGE_INVALID");
            const definition = await getDefinition(hmw.revision);
            const historical = definition.content.draft.fields;
            if (!isAidtConfirmedHmwSource(definition, hmw) && (historical.definitionHmwId !== hmw.id || historical.hmw?.trim() !== hmw.text)) throw new AidtStageError("AIDT_STAGE_INVALID");
          }
        }

        for(const idea of input.content.draft.ideas) if(idea.imageAttachment && !await tx.hasImageAttachment(idea.imageAttachment)) throw new AidtStageError("AIDT_STAGE_INVALID");
        for(const card of input.content.draft.discoveryCards??[]) if(card.photoAttachment && !await tx.hasImageAttachment(card.photoAttachment)) throw new AidtStageError("AIDT_STAGE_INVALID");
      },
      validateReport: async current => {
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
        const stage: SharedStageValue = unwrap(await tx.append({ ...input, content }, key), d);
        return { stage, replayed: false };
      },
    }));
  }
}
export const AIDT_STAGES_SERVICE = Symbol("AidtStagesService");

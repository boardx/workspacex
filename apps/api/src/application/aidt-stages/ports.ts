import type { AidtOutputEdits, AidtOutputEditTarget } from "@repo/contracts/aidt-workshop/output-edits";
import type { AidtIntakeStageId, AidtTimer, SaveStageInput, SharedStageValue } from "@repo/contracts/aidt-stages";
import type { OrgId } from "../../domain/org-id";
import type { Guarded } from "../security/permission-filter";
import type { ProjectResourceRow } from "../project/project-resource-ports";
import type { IdentityRepository } from "../identity/ports";
import type { AidtIntakeTurns } from "./intake";
import type { PrototypeVersionSource } from "@repo/contracts/design-workbench";
export type StageActor = { orgId: OrgId; userId: string; projectId: string };
export type AidtPrototypeVersionFacts = {
  seq: number;
  source: PrototypeVersionSource;
  summary: string;
  createdAt: string;
  frameCount: number;
  generatedFrameCount: number;
};
export interface StageTransaction {
  evidence?: {
    readableFile(ref: import("@repo/contracts/aidt-workshop/aidt-research-material-reference").AidtResearchMaterialReference, pastedPrefix?: string): Promise<boolean>;
    nativeDocument?(entityId: string, clientMessageId: string, attachmentId?: string): Promise<import("@repo/contracts/aidt-workshop/aidt-interviews").NativeInterviewDocumentRead | null>;
    nativeTranscript?(entityId: string, pin: import("@repo/contracts/aidt-workshop/aidt-interviews").NativeInterviewAudio): Promise<string | null>;
    surveyResponseHash(surveyId: string, responseId: string): Promise<string | null>;
  };
  guide?: {
    legacy?(stageId: number): Promise<Guarded<SharedStageValue | null>>;
    heads(): Promise<Guarded<import("./guide-progress").GuideHead[]>>;
    current(stageId: number, entityId: string): Promise<Guarded<import("./guide-workflow").GuideRecord | null>>;
    receipt(operationId: string): Promise<Guarded<{ requestKey: string } | null>>;
    append(stageId: number, entityId: string, record: import("./guide-workflow").GuideRecord, operationId: string, requestKey: string): Promise<void>;
  };
  outputEdits?: {
    read(target: AidtOutputEditTarget, sourceKey: string): Promise<Guarded<AidtOutputEdits | null>>;
    append(target: AidtOutputEditTarget, sourceKey: string, value: AidtOutputEdits): Promise<void>;
  };
  timer?(stageId: number, entityId: string): Promise<{ timer: AidtTimer | null; nowMs: number }>;
  saveTimer?(stageId: number, entityId: string, timer: AidtTimer | null): Promise<void>;
  identity: IdentityRepository;
  project: { status: string; orgStatus: string; aidt: boolean } | null;
  revision?(stageId: number, revision: number): Promise<Guarded<SharedStageValue | null>>;
  projectResources?(): Promise<Guarded<readonly ProjectResourceRow[] | null>>;
  linkedPrototypeDesign?(designId: string): Promise<Guarded<{ ownerId: string } | null>>;
  prototypeVersion?(designId: string, versionId: string): Promise<Guarded<AidtPrototypeVersionFacts | null>>;
  ensureEntityThread?(threadId: string, title: string, syncInterviewTitle?: boolean, privacyEntityId?: string): Promise<Guarded<{ threadId: string }>>;
  intakeTurns?(threadId: string, stageId: AidtIntakeStageId, entityId: string, stageRevision?: number): Guarded<AidtIntakeTurns>;
  current(stageId: number): Promise<Guarded<SharedStageValue | null>>;
  history(stageId:number,beforeRevision:number|undefined,limit:number):Promise<Guarded<SharedStageValue[]>>;
  receipt(operationId:string):Promise<Guarded<{requestKey:string;stage:SharedStageValue}|null>>;
  append(input:SaveStageInput,requestKey:string):Promise<Guarded<SharedStageValue>>;
  hasRevision(stageId:number,revision:number):Promise<boolean>;
  hasImageAttachment(ref:{attachmentId:string;threadId:string;name:string}):Promise<boolean>;
}
export interface AidtStageRepository { inProject<T>(actor:StageActor,fn:(tx:StageTransaction)=>Promise<T>):Promise<T> }
export const AIDT_STAGE_REPOSITORY = Symbol("AidtStageRepository");

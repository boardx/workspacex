import { AIDT_DEMO_TURN_MARKER, AIDT_PROTOTYPE_INTAKE_FIELDS, isAidtProblemControlText, type AidtIntakeFieldId, type AidtIntakeState, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtInterviewFindingReady, getAidtInterviewFinding, isAidtInterviewConfirmed, isAidtObservation, readAidtInterviews } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { readAidtProblemEntityDraft } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { aidtProblemEntityHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import {
  AIDT_PRIMARY_SURPRISE_ID, aidtDefinitionCards, confirmedAidtDefinitionSurprises,
  isAidtDefinitionHmwReady, isAidtDefinitionPersonaReady, isAidtDefinitionSurpriseReady,
  readAidtDefinition, readAidtDefinitionEvidenceRevision,
} from "@repo/contracts/aidt-workshop/aidt-definition";
import { parseAidtSurpriseReflection } from "@repo/contracts/aidt-workshop/aidt-surprise-reflection";
import type { AidtUiStageDraft } from "@repo/contracts/aidt-workshop/types";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import { readAidtBrainstorm } from "@repo/contracts/aidt-brainstorm";
import { isAidtCandidateRequest } from "@repo/contracts/aidt-candidate-request";
import { readAidtConfirmedBrainstormRounds } from "@repo/contracts/aidt-workshop/aidt-brainstorm";
import { AIDT_PROTOTYPE_DISCUSSION_FIELDS, isAidtPrototypeHandoffConfirmed, readAidtPrototypeEntityDraft } from "@repo/contracts/aidt-workshop/aidt-prototype-handoff";

type IntakeField = NonNullable<AidtIntakeState["nextField"]>;
export type AidtIntakeTurn = { body: string };
export type AidtIntakeTurns = Iterable<AidtIntakeTurn> | AsyncIterable<AidtIntakeTurn>;
type Evidence = Partial<Record<AidtIntakeFieldId, string>>;

const fieldLabels = {
  people: ["目标用户", "目标人群", "研究对象"],
  scene: ["具体场景", "使用场景", "场景"],
  initial: ["遇到的问题", "原始命题", "主要障碍"],
  whyWorthStudying: ["选题理由", "为什么值得研究", "研究价值"],
  sourceDetails: ["问题来源", "来源描述", "信息来源"],
  participant: ["访谈对象", "受访者", "受访对象"],
  goal: ["想了解什么", "访谈目标", "调研目标"],
  original: ["访谈问题初稿", "访谈问题", "主要问题", "问题初稿"],
  quote: ["一句原话", "受访者原话", "原话"],
  context: ["当时情境", "具体情况", "当时发生了什么"],
  priorBelief: ["原先想法", "原先判断", "原先的判断"],
  observation: ["观察到的差异", "实际看到或听到的内容", "具体发现"],
  personaName: ["画像名称", "画像角色"],
  personaSituation: ["典型情境", "典型场景", "情境"],
  personaBehavior: ["用户行为", "观察到的行为", "行为"],
  personaNeed: ["核心需求", "用户需求", "需求"],
  hmwText: ["HMW 问题", "HMW问题", "HMW"],
  sketchIdea: ["速写点子", "速写想法"],
  scamperIdea: ["改造点子", "SCAMPER 变体"],
  verificationQuestion: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.verificationQuestion],
  beforeTestBelief: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.beforeTestBelief],
  verificationBasis: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.verificationBasis],
  verificationLimits: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.verificationLimits],
  type: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.type],
  situation: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.situation],
  task: [AIDT_PROTOTYPE_DISCUSSION_FIELDS.task],
} satisfies Record<AidtIntakeFieldId, [string, ...string[]]>;

const problemFields: readonly AidtIntakeFieldId[] = ["people", "scene", "initial", "whyWorthStudying", "sourceDetails"];
const interviewFields: readonly AidtIntakeFieldId[] = ["participant", "goal", "original"];
const findingFields: readonly AidtIntakeFieldId[] = ["quote", "context"];
const surpriseFields: readonly AidtIntakeFieldId[] = ["priorBelief", "observation"];
const personaFields: readonly AidtIntakeFieldId[] = ["personaName", "personaSituation", "personaBehavior", "personaNeed"];
const hmwFields: readonly AidtIntakeFieldId[] = ["hmwText"];

function hasValue(value: string | undefined): boolean {
  const content = value?.trim().replace(/[?？。！!]+$/u, "");
  return Boolean(content && !isAidtProblemControlText(content)
    && !/^(?:什么|什么人|谁|是谁|如何填写|怎么填|待补充|未填写|暂无|不知道|[—-]+)$/u.test(content));
}

/** Undefined means no label matched; an empty value is still a recognized field. */
export function readAidtIntakeFieldLine(line: string, field: AidtIntakeFieldId, allowCompact = true): string | undefined {
  const labels = fieldLabels[field].join("|");
  const explicit = new RegExp(String.raw`^(?:\s*[-*]\s+)?(?:我(?:们)?的)?(?:${labels})(?:(?:\s*[:：]\s*|\s*是\s*)(.*)|[？?。！!])?$`, "u");
  const compact = new RegExp(String.raw`^(?:${labels})([^\s:：是，,。？?！!].*)$`, "u");
  const text = line.trim();
  const match = explicit.exec(text) ?? (allowCompact ? compact.exec(text) : null);
  return match ? match[1] ?? "" : undefined;
}

export function isAidtInterviewBackgroundLine(line: string): boolean {
  return (["participant", "goal", ...findingFields] as const)
    .some(field => readAidtIntakeFieldLine(line, field, false) !== undefined);
}

/** Earlier drafts could store an interview objective as the opening question. */
export function isAidtInterviewBackgroundOnly(text: string): boolean {
  const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(line => line && line !== AIDT_DEMO_TURN_MARKER);
  return lines.length > 0 && lines.every(isAidtInterviewBackgroundLine);
}

function suppliesField(body: string, field: AidtIntakeFieldId): boolean {
  if ((field === "sketchIdea" || field === "scamperIdea") && isAidtCandidateRequest(body, "ideation")) return false;
  return body.split(/\r?\n/u).some(line => hasValue(readAidtIntakeFieldLine(line, field)));
}

async function pending(fields: readonly AidtIntakeFieldId[], saved: Evidence, turns: AidtIntakeTurns, candidateKind?: "prototype"): Promise<IntakeField | null> {
  const missing = fields.filter(field => !hasValue(saved[field]));
  if (missing.length === 0) return null;
  let cursor = 0;
  for await (const { body } of turns) {
    if (candidateKind && isAidtCandidateRequest(body, candidateKind)) continue;
    if (suppliesField(body, missing[cursor]!)) cursor++;
    if (cursor === missing.length) return null;
  }
  const id = missing[cursor]!;
  return { id, label: fieldLabels[id][0] };
}

type DefinitionIntake = { fields: readonly AidtIntakeFieldId[]; values: Evidence; confirmed: boolean };

function definitionIntake(draft: AidtUiStageDraft, entityId: string, interviews: SharedStageValue): DefinitionIntake {
  const records = readAidtDefinition(draft.fields);
  if (records.invalid) throw new AidtStageError("AIDT_STAGE_INVALID");
  const evidence = interviews.content.draft;
  const readyInterviewIds = new Set(readAidtInterviews(evidence.fields)
    .filter(interview => aidtInterviewFindingReady(evidence, interview, interviews.projectId))
    .map(interview => interview.id));
  const cards = aidtDefinitionCards(evidence.discoveryCards ?? [], evidence.fields).filter(card => readyInterviewIds.has(card.id));
  const primary = parseAidtSurpriseReflection(draft, cards, interviews.revision);
  const primaryConfirmed = primary.confirmed && (primary.status === "none" || primary.cardIds.length > 0);
  if (entityId === AIDT_PRIMARY_SURPRISE_ID) {
    return {
      fields: primary.status === "none" ? [] : surpriseFields,
      values: { priorBelief: primary.priorBelief, observation: primary.surprisingFinding },
      confirmed: primaryConfirmed,
    };
  }

  // These checks govern only the cursor status. Chat inputs never save or confirm the card.
  const cardIds = new Set(cards.map(card => card.id));
  const canConfirm = primaryConfirmed && readAidtDefinitionEvidenceRevision(draft.fields) === interviews.revision;
  const confirmedSurprises = new Set(confirmedAidtDefinitionSurprises(draft.fields)
    .filter(item => item.id === AIDT_PRIMARY_SURPRISE_ID || records.surprises.some(record =>
      record.id === item.id && isAidtDefinitionSurpriseReady(record, cardIds)))
    .map(item => item.id));
  const persona = records.personas.find(item => item.id === entityId && !item.archived);
  if (persona) return {
    fields: personaFields, values: { personaName: persona.name, personaSituation: persona.situation, personaBehavior: persona.behavior, personaNeed: persona.need },
    confirmed: canConfirm && persona.confirmed && isAidtDefinitionPersonaReady(persona, cardIds, confirmedSurprises),
  };
  const hmw = records.hmws.find(item => item.id === entityId && !item.archived);
  if (hmw) return {
    fields: hmwFields, values: { hmwText: hmw.text },
    confirmed: canConfirm && hmw.confirmed && isAidtDefinitionHmwReady(hmw, records.personas, cardIds, confirmedSurprises),
  };
  const surprise = records.surprises.find(item => item.id === entityId && !item.archived);
  if (surprise) return {
    fields: surpriseFields, values: { priorBelief: surprise.priorBelief, observation: surprise.observation },
    confirmed: canConfirm && surprise.confirmed && isAidtDefinitionSurpriseReady(surprise, cardIds),
  };
  throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
}

export async function projectAidtIntake(stage: SharedStageValue, entityId: string, turns: AidtIntakeTurns, interviews?: SharedStageValue): Promise<AidtIntakeState> {
  const { revision } = stage;
  const draft = stage.content.draft;
  const result = (nextField: IntakeField | null, confirmed = false): AidtIntakeState => ({
    revision, nextField, phase: confirmed ? "confirmed" : nextField ? "collecting" : "reviewing",
  });
  if (stage.stageId === 1) {
    if (await aidtProblemEntityHasConfirmation(stage, entityId)) return result(null, true);
    return result(await pending(problemFields, readAidtProblemEntityDraft(draft, entityId).fields, turns));
  }
  if (stage.stageId === 3) {
    if (!interviews) throw new AidtStageError("AIDT_STAGE_PREREQUISITE");
    const { fields, values, confirmed } = definitionIntake(draft, entityId, interviews);
    return confirmed ? result(null, true) : result(await pending(fields, values, turns));
  }
  if (stage.stageId === 4) {
    const session = readAidtBrainstorm(draft.fields, entityId);
    if (!session?.guided || session.archived) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
    const { phase, dimension } = session.guided;
    if (phase === "selecting") {
      const confirmed = readAidtConfirmedBrainstormRounds(draft, stage.projectId, { sessionId: entityId }).length > 0;
      return result(null, confirmed);
    }
    if (phase === "sharing" && session.candidates.length < session.count - 1) return result(await pending(["sketchIdea"], {}, turns));
    if (phase === "scamper" && dimension && session.candidates.length < session.count) return result(await pending(["scamperIdea"], {}, turns));
    return result(null);
  }
  if (stage.stageId === 5) {
    const prototype = readAidtPrototypeEntityDraft(draft, entityId);
    if (!prototype || prototype.fields.prototypeArchived === "true") throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
    if (isAidtPrototypeHandoffConfirmed(prototype)) return result(null, true);
    return result(await pending(AIDT_PROTOTYPE_INTAKE_FIELDS, prototype.fields, turns, "prototype"));
  }
  const interview = readAidtInterviews(draft.fields).find(item => item.id === entityId);
  if (!interview) throw new AidtStageError("AIDT_STAGE_NOT_FOUND");
  if (isAidtInterviewConfirmed(draft.fields, entityId)
    && aidtInterviewFindingReady(draft, interview, stage.projectId)) return result(null, true);
  if (isAidtObservation(interview)) return result(null);
  if (!interview.guideConfirmed) {
    return result(await pending(interviewFields, {
      participant: interview.participantRole || interview.displayName,
      goal: interview.goal,
      original: isAidtInterviewBackgroundOnly(interview.original) ? undefined : interview.original,
    }, turns));
  }
  // Draft cursor only. Consent, verified excerpt, finding and completion retain their own checks.
  return result(await pending(findingFields, getAidtInterviewFinding(draft, interview), turns));
}

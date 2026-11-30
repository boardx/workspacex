import { AIDT_DEMO_TURN_MARKER, isAidtProblemControlText, type AidtIntakeFieldId, type AidtIntakeState, type SharedStageValue } from "@repo/contracts/aidt-stages";
import { aidtInterviewFindingReady, getAidtInterviewFinding, isAidtInterviewConfirmed, isAidtObservation, readAidtInterviews } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { readAidtProblemEntityDraft } from "@repo/contracts/aidt-workshop/aidt-problem-entities";
import { aidtProblemEntityHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import { AidtStageError } from "../../domain/aidt-stages/errors";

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
} satisfies Record<AidtIntakeFieldId, [string, ...string[]]>;

const problemFields: readonly AidtIntakeFieldId[] = ["people", "scene", "initial", "whyWorthStudying", "sourceDetails"];
const interviewFields: readonly AidtIntakeFieldId[] = ["participant", "goal", "original"];
const findingFields: readonly AidtIntakeFieldId[] = ["quote", "context"];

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
  return body.split(/\r?\n/u).some(line => hasValue(readAidtIntakeFieldLine(line, field)));
}

async function pending(fields: readonly AidtIntakeFieldId[], saved: Evidence, turns: AidtIntakeTurns): Promise<IntakeField | null> {
  const missing = fields.filter(field => !hasValue(saved[field]));
  if (missing.length === 0) return null;
  let cursor = 0;
  for await (const { body } of turns) {
    if (suppliesField(body, missing[cursor]!)) cursor++;
    if (cursor === missing.length) return null;
  }
  const id = missing[cursor]!;
  return { id, label: fieldLabels[id][0] };
}

export async function projectAidtIntake(stage: SharedStageValue, entityId: string, turns: AidtIntakeTurns): Promise<AidtIntakeState> {
  const { revision } = stage;
  const draft = stage.content.draft;
  const result = (nextField: IntakeField | null, confirmed = false): AidtIntakeState => ({
    revision, nextField, phase: confirmed ? "confirmed" : nextField ? "collecting" : "reviewing",
  });
  if (stage.stageId === 1) {
    if (await aidtProblemEntityHasConfirmation(stage, entityId)) return result(null, true);
    return result(await pending(problemFields, readAidtProblemEntityDraft(draft, entityId).fields, turns));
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

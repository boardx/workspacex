import { z } from "zod";
import { AIDT_GUIDE_FIELDS, AidtGuideRound, AidtGuideExchange, parseAidtStoryboard, type AidtGuideCommand, type AidtGuideField, type AidtGuideStage, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { AidtTestGuideBasis } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import type { GuideDialogueResult } from "./guide-dialogue";
import { hasValue } from "./intake-fields";
import { AidtStageError } from "../../domain/aidt-stages/errors";

export const GuideRecord = z.object({
  revision: z.number().int().nonnegative(),
  sourceKey: z.string(),
  round: AidtGuideRound.optional(),
  nativeTurn: z.object({runId:z.string(),chatMessageId:z.string()}).optional(),
  roundBinding: z.object({artifactRevision:z.number().int().nonnegative(), evidenceKey:z.string().nullable()}).optional(),
  exchanges: z.array(AidtGuideExchange).optional(),
  dialogue: z.literal(true).optional(),
  skippedProblemFields: z.array(z.string()).optional(),
  skippedDiscoveryFields: z.array(z.string()).optional(),
  revisitDiscoveryField: z.string().optional(),
  observationGuide: z.literal(true).optional(),
  transcriptEvidenceKey: z.string().optional(),
  evidenceKey: z.string().optional(),
  testBasis: AidtTestGuideBasis.optional(),
  confirmed: z.record(z.string()),
  proposal: z.object({ fieldId: z.string(), value: z.string(), artifactRevision: z.number().int().nonnegative(), originalQuestions: z.string().max(1000).optional() }).nullable(),
});
export type GuideRecord = z.infer<typeof GuideRecord>;
const ideaDetails = ["usage", "verificationGoal"];
const testPreparation = ["testTask", "testQuestions", "testObservation"];
const testResults = ["feedback", "evidenceGap", "improvement", "understandingChangeStatus", "afterTestBelief", "returnStep", "returnReason"];
const scamperOutputs = ["scamperIdea", "selectedIdea", ...ideaDetails];
/** Revisit the result and next action when the student changes the type of research. */
export function forTestBasis(record: GuideRecord, basis: z.infer<typeof AidtTestGuideBasis>): GuideRecord {
  if ((record.testBasis ?? "field") === basis) return record;
  return { ...record, testBasis:basis, evidenceKey:undefined, round:undefined, roundBinding:undefined, exchanges:undefined, transcriptEvidenceKey:undefined,
    confirmed:record.confirmed.testGoal ? { testGoal:record.confirmed.testGoal } : {},
    proposal:record.proposal?.fieldId === "testGoal" ? record.proposal : null };
}
/** Changing a source answer requires the student to review its dependent material again.
 * Native drafts and prior revisions retain the old text for that review. */
const dependencies: Partial<Record<AidtGuideStage, Record<string, string[]>>> = {
  3: { surpriseStatus: ["observation"] },
  2: { participant: ["interviewQuestions", "observationFinding", "quote", "context"], goal: ["interviewQuestions", "observationFinding", "quote", "context"], interviewQuestions: ["observationFinding", "quote", "context"] },
  4: { seedIdea: ["dimension", ...scamperOutputs], dimension: scamperOutputs, selectedIdea: ideaDetails },
  5: { prototypeType: ["storyboard"] },
  6: { testGoal: [...testPreparation, ...testResults],
    testTask: testResults, testQuestions: testResults, testObservation: testResults,
    feedback: ["improvement", "understandingChangeStatus", "afterTestBelief", "returnStep", "returnReason"],
    evidenceGap: ["improvement", "understandingChangeStatus", "afterTestBelief", "returnStep", "returnReason"],
    understandingChangeStatus: ["afterTestBelief"], returnStep: ["returnReason"] },
};
export type GuideConfig = {
  optionalFields?: readonly string[];
  fields: readonly AidtGuideField[];
  waiting: (field: AidtGuideField) => string | null;
};
export type AidtGuideInput = {
  stageId: AidtGuideStage;
  record: GuideRecord;
  config: (confirmed: Record<string, string>) => GuideConfig;
  artifactRevision: number;
  roundBinding?: GuideRecord["roundBinding"];
  command?: AidtGuideCommand;
  dialogue?: GuideDialogueResult;
  existingProblemValues?: Record<string, string>;
};
export type AidtGuideProjection = { record: GuideRecord; view: AidtGuideState };
function validLayout(stageId: AidtGuideStage, fieldId: string, value: string | undefined) {
  return stageId !== 5 || fieldId !== "storyboard" || !!parseAidtStoryboard(value);
}
export function acceptsGuideValue(stageId: AidtGuideStage, field: AidtGuideField, value: string) {
  return value.length <= field.maxLength && validLayout(stageId, field.id, value)
    && (!field.choices || Object.hasOwn(field.choices, value))
    && (hasValue(value) || (stageId === 7 && /^(?:待补充?|暂无)[。！!]?$/u.test(value)));
}
function collectAnswer(confirmed: Record<string, string>, stageId: AidtGuideStage, fieldId: string, value: string) {
  if (confirmed[fieldId] && confirmed[fieldId] !== value) {
    for (const dependent of dependencies[stageId]?.[fieldId] ?? []) delete confirmed[dependent];
  }
  confirmed[fieldId] = value;
}
export function missingGuideFields(stageId: AidtGuideStage, config: GuideConfig, confirmed: GuideRecord["confirmed"]) {
  return config.fields.filter(field => !config.optionalFields?.includes(field.id) && (!confirmed[field.id] || !validLayout(stageId, field.id, confirmed[field.id])));
}
export function readAidtGuideProjection(input: AidtGuideInput, record: GuideRecord): AidtGuideProjection {
  const config = input.config(record.confirmed);
  const pending = record.proposal;
  const missing = missingGuideFields(input.stageId, config, record.confirmed);
  const field = config.fields.find(f => pending?.fieldId === f.id)
    ?? config.fields.find(f => f.id === record.revisitDiscoveryField)
    ?? missing.find(f => !record.skippedProblemFields?.includes(f.id) && !record.skippedDiscoveryFields?.includes(f.id)) ?? null;
  const waitingFor = field ? config.waiting(field) : missing.length
    ? "其余问题已跳过。可以补充讨论要点，或回复“缺的信息直接推理”来核对草稿。" : null;
  return { record, view: {
    stageId: input.stageId, revision: record.revision, artifactRevision: input.artifactRevision,
    phase: pending && !waitingFor ? "reviewing" : field || waitingFor ? "collecting" : "ready",
    currentField: record.round || waitingFor ? null : field, proposal: record.round || waitingFor || !pending ? null : { fieldId: pending.fieldId, value: pending.value },
    ...(record.round && {round:record.round}),
    confirmed: record.confirmed, waitingFor: record.round ? null : waitingFor, ...(record.exchanges && { exchanges: record.exchanges }),
  } };
}

export function proposeAidtGuideField(input: AidtGuideInput, { record, view }: AidtGuideProjection): AidtGuideProjection {
  const { command, stageId } = input;
  if (command?.action !== "propose") throw new AidtStageError("AIDT_STAGE_INVALID");
  const config = input.config(record.confirmed);
  const field = config.fields.find(candidate => candidate.id === command.fieldId);
  if (!field || config.waiting(field) || (!record.confirmed[field.id] && field.id !== view.currentField?.id && !config.optionalFields?.includes(field.id))
    || (record.proposal && record.proposal.fieldId !== field.id) || !acceptsGuideValue(stageId, field, command.value)) {
    throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  // An edit stays provisional until approved. The last approved material remains available to its artifact.
  return readAidtGuideProjection(input, { ...record, revision: record.revision + 1,
    proposal: { fieldId: field.id, value: command.value, artifactRevision: input.artifactRevision } });
}

export function confirmAidtGuideField(input: AidtGuideInput, { record, view }: AidtGuideProjection): AidtGuideProjection {
  const { command, stageId } = input;
  const { proposal } = record;
  if (command?.action !== "confirm" || !proposal || view.phase !== "reviewing" || proposal.fieldId !== command.fieldId
    || !view.currentField || !acceptsGuideValue(stageId, view.currentField, proposal.value)) throw new AidtStageError("AIDT_STAGE_INVALID");
  if (proposal.artifactRevision !== input.artifactRevision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  const confirmed = { ...record.confirmed };
  collectAnswer(confirmed, stageId, proposal.fieldId, proposal.value);
  return readAidtGuideProjection(input, { ...record, revision: record.revision + 1, proposal: null, confirmed });
}

export function applyAidtGuideMessage(input: AidtGuideInput, { record }: AidtGuideProjection): AidtGuideProjection {
  const { command, dialogue, stageId } = input;
  if (command?.action !== "message" || !dialogue) throw new AidtStageError("AIDT_STAGE_INVALID");
  const confirmed = { ...record.confirmed };
  const visited = new Set<string>();
  const invalidated = new Set<string>();
  let omittedTestBelief = false;
  let needsReturnReason = false;
  let clearedReturnReason = false;
  // Correcting a prerequisite clears dependent answers before an explicit replacement in this turn.
  for (const item of AIDT_GUIDE_FIELDS[stageId]) {
    const answers = dialogue.answers.filter(answer => answer.fieldId === item.id);
    if (!answers.length) continue;
    const value = answers[0]!.value;
    const config = input.config(confirmed);
    const field = config.fields.find(candidate => candidate.id === item.id);
    // Consult the configured applicability rule rather than duplicating its status choices.
    // A non-applicable test judgment must not roll back the student's other valid reflections.
    if (!field && stageId === 6 && item.id === "afterTestBelief") {
      const { understandingChangeStatus: _status, ...withoutStatus } = confirmed;
      const unconditioned = input.config(withoutStatus);
      const applicable = unconditioned.fields.find(candidate => candidate.id === item.id);
      if (applicable && !unconditioned.waiting(applicable) && answers.length === 1 && acceptsGuideValue(stageId, applicable, value)) {
        visited.add(item.id);
        delete confirmed[item.id];
        omittedTestBelief = true;
        continue;
      }
    }
    if (field && stageId === 6 && field.id === "returnReason" && value === "" && answers.length === 1 && !config.waiting(field)) {
      visited.add(field.id);
      delete confirmed[field.id];
      clearedReturnReason = true;
      continue;
    }
    const reusingNativeValue = stageId === 1 && dialogue.reviewProblem && input.existingProblemValues?.[item.id] === value && hasValue(value);
    if (!field || config.waiting(field) || answers.length !== 1 || (!reusingNativeValue && !acceptsGuideValue(stageId, field, value))) {
      throw new AidtStageError("AIDT_STAGE_INVALID");
    }
    if (stageId === 6 && field.id === "returnReason" && record.confirmed.returnStep
      && record.confirmed.returnStep !== confirmed.returnStep && value === record.confirmed.returnReason) {
      visited.add(field.id);
      needsReturnReason = true;
      continue;
    }
    if (record.proposal?.fieldId === field.id && record.proposal.value === value
      && record.proposal.artifactRevision !== input.artifactRevision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
    if (confirmed[field.id] && confirmed[field.id] !== value) {
      for (const dependent of dependencies[stageId]?.[field.id] ?? []) invalidated.add(dependent);
    }
    visited.add(field.id);
    collectAnswer(confirmed, stageId, field.id, value);
  }
  if (visited.size !== dialogue.answers.length) throw new AidtStageError("AIDT_STAGE_INVALID");
  needsReturnReason ||= stageId === 6 && !!record.confirmed.returnStep
    && record.confirmed.returnStep !== confirmed.returnStep && !confirmed.returnReason;
  const omission = "本轮未将测试后看法写入判断字段：当前认识变化状态不适用该项。你的原话仍保留在本轮对话中，其他有效内容已记录。";
  const notices = [omittedTestBelief ? omission : "", clearedReturnReason
    ? "已撤回本次返回理由，返回步骤仍保留。请重新说明这次返回的理由或所需支持。" : "", needsReturnReason && !clearedReturnReason
    ? "返回步骤已改变，旧理由未自动沿用。请重新确认返回理由；如果仍适用，可以直接再说一次。" : ""].filter(Boolean).join("\n\n");
  const skippedProblemFields = record.skippedProblemFields?.filter(id => !visited.has(id)) ?? [];
  if (stageId === 1 && dialogue.skipProblemField && !skippedProblemFields.includes(dialogue.skipProblemField)) {
    skippedProblemFields.push(dialogue.skipProblemField);
  }
  const reply = notices ? dialogue.reply.slice(0, 1998 - notices.length) + "\n\n" + notices : dialogue.reply;
  return readAidtGuideProjection(input, { ...record, revision: record.revision + 1, confirmed,
    ...(stageId === 2 && visited.size > 0 && {
      skippedDiscoveryFields: record.skippedDiscoveryFields?.filter(id => !visited.has(id)),
      revisitDiscoveryField: visited.has(record.revisitDiscoveryField ?? "") ? undefined : record.revisitDiscoveryField,
    }),
    ...(stageId === 1 && (record.skippedProblemFields || skippedProblemFields.length) && { skippedProblemFields }),
    dialogue: dialogue.answers.length ? true : record.dialogue,
    proposal: record.proposal && !dialogue.reviewProblem && record.proposal.fieldId !== dialogue.skipProblemField && !visited.has(record.proposal.fieldId) && !invalidated.has(record.proposal.fieldId) ? record.proposal : null,
    exchanges: [...record.exchanges ?? [], { student: command.value, assistant: reply }],
  });
}

/** Move the interview conversation without manufacturing an answer to the bypassed question. */
export function navigateDiscovery(record: GuideRecord, config: GuideConfig, message: string): GuideRecord | undefined {
  const words = message.trim().replace(/[。！!]$/u, "");
  const skip = /^(?:请)?(?:先)?(?:跳过|略过)(?:这(?:一)?(?:项|题|步|个问题))?(?:吧)?$/u.test(words);
  const back = /^(?:请)?(?:返回|回到|退回|回退|回)(?:上一步|上一题|上一项)$/u.test(words);
  if ((!skip && !back) || record.proposal || record.round) return;
  const fields = config.fields.filter(field => ["quote", "context", "observationFinding"].includes(field.id));
  const skipped = record.skippedDiscoveryFields ?? [];
  const active = config.fields.find(field => field.id === record.revisitDiscoveryField)
    ?? config.fields.find(field => !config.optionalFields?.includes(field.id) && !record.confirmed[field.id] && !skipped.includes(field.id));
  if (active && (!fields.includes(active) || config.waiting(active))) return;
  const index = active ? fields.indexOf(active) : fields.length;
  const target = skip ? active : fields[index - 1];
  if (!target) return;
  const reply = skip ? "已跳过" + target.label + "，可稍后补充。" : target.prompt;
  return { ...record, dialogue: true, revision: record.revision + 1,
    skippedDiscoveryFields: skip ? [...new Set([...skipped, target.id])] : skipped.filter(id => id !== target.id),
    revisitDiscoveryField: back ? target.id : undefined,
    exchanges: [...record.exchanges ?? [], { student: message, assistant: reply }] };
}

export function selectedInterviewQuote(message: string, quote: string, transcript: string | undefined) {
  if (!transcript?.includes(quote)) return false;
  if (message.includes(quote)) return true;
  const selected = /^(?:我(?:们)?(?:选|选择)|选|选择|就用|用)?(?:转写中?的?)?第([一二三四五六七八九十]|[1-9]\d?)句[。！!]?$/u.exec(message.trim());
  if (!selected) return false;
  const ordinal = Number(selected[1]) || "一二三四五六七八九十".indexOf(selected[1]!) + 1;
  const sentence = transcript.match(/[^。！？!?\n]+[。！？!?]*/gu)?.[ordinal - 1]?.trim();
  return sentence === quote || sentence?.replace(/[。！？!?]+$/u, "") === quote;
}

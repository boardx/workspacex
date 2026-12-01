import { z } from "zod";
import { parseAidtStoryboard, type AidtGuideCommand, type AidtGuideField, type AidtGuideStage, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { AidtTestGuideBasis } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import { hasValue } from "./intake-fields";
import { AidtStageError } from "../../domain/aidt-stages/errors";

export const GuideRecord = z.object({
  revision: z.number().int().nonnegative(),
  sourceKey: z.string(),
  evidenceKey: z.string().optional(),
  testBasis: AidtTestGuideBasis.optional(),
  confirmed: z.record(z.string()),
  proposal: z.object({ fieldId: z.string(), value: z.string(), artifactRevision: z.number().int().nonnegative() }).nullable(),
});
export type GuideRecord = z.infer<typeof GuideRecord>;
const ideaDetails = ["usage", "verificationGoal"];
const scamperOutputs = ["scamperIdea", "selectedIdea", ...ideaDetails];
/** Revisit the result and next action when the student changes the type of research. */
export function forTestBasis(record: GuideRecord, basis: z.infer<typeof AidtTestGuideBasis>): GuideRecord {
  if ((record.testBasis ?? "field") === basis) return record;
  return { ...record, testBasis:basis, evidenceKey:undefined,
    confirmed:record.confirmed.testGoal ? { testGoal:record.confirmed.testGoal } : {},
    proposal:record.proposal?.fieldId === "testGoal" ? record.proposal : null };
}
/** Changing a source answer requires the student to review its dependent material again.
 * Native drafts and prior revisions retain the old text for that review. */
const dependencies: Partial<Record<AidtGuideStage, Record<string, string[]>>> = {
  2: { participant: ["quote", "context"], goal: ["quote", "context"] },
  4: { seedIdea: ["dimension", ...scamperOutputs], dimension: scamperOutputs, selectedIdea: ideaDetails },
  5: { prototypeType: ["storyboard"] },
  6: { testGoal: ["feedback", "evidenceGap", "improvement"], feedback: ["improvement"], evidenceGap: ["improvement"] },
};
export type GuideConfig = {
  fields: readonly AidtGuideField[];
  waiting: (field: AidtGuideField) => string | null;
};
export type AidtGuideInput = { stageId: AidtGuideStage; record: GuideRecord; config: (confirmed: Record<string, string>) => GuideConfig; artifactRevision: number; command?: AidtGuideCommand };
export type AidtGuideProjection = { record: GuideRecord; view: AidtGuideState };
function validLayout(stageId: AidtGuideStage, fieldId: string, value: string | undefined) {
  return stageId !== 5 || fieldId !== "storyboard" || !!parseAidtStoryboard(value);
}
export function readAidtGuideProjection(input: AidtGuideInput, record: GuideRecord): AidtGuideProjection {
  const config = input.config(record.confirmed);
  const pending = record.proposal;
  const field = config.fields.find(f => pending?.fieldId === f.id)
    ?? config.fields.find(f => !record.confirmed[f.id] || !validLayout(input.stageId, f.id, record.confirmed[f.id])) ?? null;
  const waitingFor = field && config.waiting(field);
  return { record, view: {
    stageId: input.stageId, revision: record.revision, artifactRevision: input.artifactRevision,
    phase: pending && !waitingFor ? "reviewing" : field ? "collecting" : "ready",
    currentField: waitingFor ? null : field, proposal: waitingFor || !pending ? null : { fieldId: pending.fieldId, value: pending.value },
    confirmed: record.confirmed, waitingFor,
  } };
}

export function proposeAidtGuideField(input: AidtGuideInput, { record, view }: AidtGuideProjection): AidtGuideProjection {
  const { command, stageId } = input;
  if (command?.action !== "propose") throw new AidtStageError("AIDT_STAGE_INVALID");
  const config = input.config(record.confirmed);
  const field = config.fields.find(candidate => candidate.id === command.fieldId);
  const allowsUnknown = stageId === 7 && /^(?:待补充?|暂无)[。！!]?$/u.test(command.value);
  if (!field || config.waiting(field) || (!record.confirmed[field.id] && field.id !== view.currentField?.id)
    || (record.proposal && record.proposal.fieldId !== field.id) || command.value.length > field.maxLength
    || !validLayout(stageId, field.id, command.value) || (!hasValue(command.value) && !allowsUnknown)) {
    throw new AidtStageError("AIDT_STAGE_INVALID");
  }
  return readAidtGuideProjection(input, { ...record, revision: record.revision + 1,
    proposal: { fieldId: field.id, value: command.value, artifactRevision: input.artifactRevision } });
}

export function confirmAidtGuideField(input: AidtGuideInput, { record, view }: AidtGuideProjection): AidtGuideProjection {
  const { command, stageId } = input;
  const { proposal } = record;
  if (command?.action !== "confirm" || !proposal || view.phase !== "reviewing" || proposal.fieldId !== command.fieldId
    || !validLayout(stageId, proposal.fieldId, proposal.value)) throw new AidtStageError("AIDT_STAGE_INVALID");
  if (proposal.artifactRevision !== input.artifactRevision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  const confirmed = { ...record.confirmed };
  if (confirmed[proposal.fieldId] && confirmed[proposal.fieldId] !== proposal.value) {
    for (const id of dependencies[stageId]?.[proposal.fieldId] ?? []) delete confirmed[id];
  }
  confirmed[proposal.fieldId] = proposal.value;
  return readAidtGuideProjection(input, { ...record, revision: record.revision + 1, proposal: null, confirmed });
}

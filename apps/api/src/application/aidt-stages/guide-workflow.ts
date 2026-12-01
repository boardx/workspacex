import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { z } from "zod";
import { AIDT_GUIDE_FIELDS, AidtGuideExchange, parseAidtStoryboard, type AidtGuideCommand, type AidtGuideField, type AidtGuideStage, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { AidtTestGuideBasis } from "@repo/contracts/aidt-workshop/aidt-test-groups";
import type { GuideDialogueResult } from "./guide-dialogue";
import { hasValue } from "./intake-fields";
import { AidtStageError } from "../../domain/aidt-stages/errors";

export const GuideRecord = z.object({
  revision: z.number().int().nonnegative(),
  sourceKey: z.string(),
  exchanges: z.array(AidtGuideExchange).optional(),
  dialogue: z.literal(true).optional(),
  observationGuide: z.literal(true).optional(),
  transcriptEvidenceKey: z.string().optional(),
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
  return { ...record, testBasis:basis, evidenceKey:undefined, exchanges:undefined, transcriptEvidenceKey:undefined,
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
  6: { testGoal: ["feedback", "evidenceGap", "improvement", "understandingChangeStatus", "afterTestBelief", "returnStep", "returnReason"],
    feedback: ["improvement", "understandingChangeStatus", "afterTestBelief", "returnStep", "returnReason"],
    evidenceGap: ["improvement", "understandingChangeStatus", "afterTestBelief", "returnStep", "returnReason"],
    understandingChangeStatus: ["afterTestBelief"], returnStep: ["returnReason"] },
};
export type GuideConfig = {
  fields: readonly AidtGuideField[];
  waiting: (field: AidtGuideField) => string | null;
};
type Input = { stageId: AidtGuideStage; record: GuideRecord; config: (confirmed: Record<string, string>) => GuideConfig; artifactRevision: number; command?: AidtGuideCommand; dialogue?: GuideDialogueResult };
const state = Annotation.Root({ input: Annotation<Input>(), record: Annotation<GuideRecord>(), view: Annotation<AidtGuideState>() });
function validLayout(stageId: AidtGuideStage, fieldId: string, value: string | undefined) {
  return stageId !== 5 || fieldId !== "storyboard" || !!parseAidtStoryboard(value);
}
function acceptsValue(stageId: AidtGuideStage, field: AidtGuideField, value: string) {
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
function view(input: Input, record: GuideRecord): AidtGuideState {
  const config = input.config(record.confirmed);
  const pending = record.proposal;
  const field = config.fields.find(f => pending?.fieldId === f.id)
    ?? config.fields.find(f => !record.confirmed[f.id] || !validLayout(input.stageId, f.id, record.confirmed[f.id])) ?? null;
  const waitingFor = field && config.waiting(field);
  return {
    stageId: input.stageId, revision: record.revision, artifactRevision: input.artifactRevision,
    phase: pending && !waitingFor ? "reviewing" : field ? "collecting" : "ready",
    currentField: waitingFor ? null : field, proposal: waitingFor || !pending ? null : { fieldId: pending.fieldId, value: pending.value },
    confirmed: record.confirmed, waitingFor, ...(record.exchanges && { exchanges: record.exchanges }),
  };
}

function compileGuide(stageId: AidtGuideStage) {
  return new StateGraph(state)
    .addNode("locateField", ({ input }) => ({ record: input.record, view: view(input, input.record) }))
    .addNode("propose", ({ input, record, view: current }) => {
      const cmd = input.command;
      if (cmd?.action !== "propose") throw new AidtStageError("AIDT_STAGE_INVALID");
      const config = input.config(record.confirmed);
      const field = config.fields.find(f => f.id === cmd.fieldId);
      if (!field || config.waiting(field) || (!record.confirmed[field.id] && field.id !== current.currentField?.id)
        || (record.proposal && record.proposal.fieldId !== field.id) || !acceptsValue(stageId, field, cmd.value)) throw new AidtStageError("AIDT_STAGE_INVALID");
      // An edit stays provisional until approved. The last approved material remains available to its artifact.
      return { record: { ...record, revision: record.revision + 1,
        proposal: { fieldId: field.id, value: cmd.value, artifactRevision: input.artifactRevision } } };
    })
    .addNode("confirm", ({ input, record, view: current }) => {
      const cmd = input.command, proposal = record.proposal;
      if (cmd?.action !== "confirm" || !proposal || current.phase !== "reviewing" || proposal.fieldId !== cmd.fieldId || !current.currentField || !acceptsValue(stageId, current.currentField, proposal.value)) throw new AidtStageError("AIDT_STAGE_INVALID");
      if (proposal.artifactRevision !== input.artifactRevision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
      const confirmed = { ...record.confirmed };
      collectAnswer(confirmed, stageId, proposal.fieldId, proposal.value);
      return { record: { ...record, revision: record.revision + 1, proposal: null, confirmed } };
    })
    .addNode("message", ({ input, record }) => {
      const cmd = input.command, dialogue = input.dialogue;
      if (cmd?.action !== "message" || !dialogue) throw new AidtStageError("AIDT_STAGE_INVALID");
      const confirmed = { ...record.confirmed };
      const visited = new Set<string>();
      // Apply in curriculum order so a corrected prerequisite invalidates old
      // dependent answers before a student can replace them in this same turn.
      for (const item of AIDT_GUIDE_FIELDS[stageId]) {
        const answers = dialogue.answers.filter(answer => answer.fieldId === item.id);
        if (!answers.length) continue;
        const value = answers[0]!.value;
        const config = input.config(confirmed);
        const field = config.fields.find(field => field.id === item.id);
        if (!field || config.waiting(field) || answers.length !== 1 || !acceptsValue(stageId, field, value)) {
          throw new AidtStageError("AIDT_STAGE_INVALID");
        }
        if (record.proposal?.fieldId === field.id && record.proposal.value === value &&
          record.proposal.artifactRevision !== input.artifactRevision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
        visited.add(field.id);
        collectAnswer(confirmed, stageId, field.id, value);
      }
      if (visited.size !== dialogue.answers.length) throw new AidtStageError("AIDT_STAGE_INVALID");
      return { record: { ...record, revision: record.revision + 1, confirmed, dialogue: dialogue.answers.length ? true as const : record.dialogue,
        proposal: record.proposal && !visited.has(record.proposal.fieldId) ? record.proposal : null,
        exchanges: [...record.exchanges ?? [], { student: cmd.value, assistant: dialogue.reply }],
      } };
    })
    .addNode("nextField", ({ input, record }) => ({ view: view(input, record) }))
    .addEdge(START, "locateField")
    .addConditionalEdges("locateField", ({ input }) => input.command?.action ?? END, ["confirm", "propose", "message", END])
    .addEdge("message", "nextField").addEdge("propose", "nextField").addEdge("confirm", "nextField").addEdge("nextField", END)
    .compile({ name: "aidt-guide-" + stageId });
}
const graphs = new Map(Object.keys(AIDT_GUIDE_FIELDS).map(key => {
  const id = Number(key) as AidtGuideStage;
  return [id, compileGuide(id)] as const;
}));
export async function runAidtGuide(input: Input) {
  if (input.command && input.command.expectedRevision !== input.record.revision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  const { record, view } = await graphs.get(input.stageId)!.invoke({ input });
  return { record, view };
}

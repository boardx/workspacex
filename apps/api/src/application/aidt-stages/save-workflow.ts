import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { aidtStageHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import type { AidtIntakeState, SharedStageValue } from "@repo/contracts/aidt-stages";
import { AidtStageError } from "../../domain/aidt-stages/errors";
import {
  applyAidtGuideMessage, confirmAidtGuideField, proposeAidtGuideField, readAidtGuideProjection, type AidtGuideInput, type AidtGuideProjection,
} from "./guide-workflow";
import { isRoundCommand, transitionGuideRound } from "./guide-round";
import { projectAidtIntake, type AidtIntakeTurns } from "./intake";

type SaveResult = { stage: SharedStageValue; replayed: boolean };
type Revisions = Readonly<Record<number, SharedStageValue>>;
type SaveOperations = {
  readReceipt: () => Promise<SaveResult | null>;
  readCurrent: () => Promise<SharedStageValue | null>;
  validatePrerequisites: (current: SharedStageValue | null) => Promise<void>;
  validateSources: (current: SharedStageValue | null) => Promise<void>;
  validateContent: (current: SharedStageValue | null) => Promise<void>;
  validateReport: (current: SharedStageValue | null) => Promise<void>;
  append: (current: SharedStageValue | null) => Promise<SaveResult>;
};
type Operation = { kind: "save"; operations: SaveOperations }
  | { kind: "progress"; stages: Revisions; pending: readonly number[] }
  | { kind: "guide"; input: AidtGuideInput }
  | { kind: "intake"; stage: SharedStageValue; entityId: string; turns: AidtIntakeTurns; interviews?: SharedStageValue };

const WorkshopState = Annotation.Root({
  operation: Annotation<Operation>(),
  current: Annotation<SharedStageValue | null>(),
  result: Annotation<SaveResult | null>(),
  completed: Annotation<readonly number[]>(),
  unlocked: Annotation<readonly number[]>(),
  intake: Annotation<AidtIntakeState | null>(),
  guide: Annotation<AidtGuideProjection | null>(),
});

function saveOperations(state: typeof WorkshopState.State): SaveOperations {
  if (state.operation.kind !== "save") throw new Error("Expected an AIDT save operation");
  return state.operation.operations;
}

const step = new StateGraph(WorkshopState)
  .addNode("resolveIntake", async ({ operation }) => {
    if (operation.kind !== "intake") throw new Error("Expected an AIDT intake operation");
    return { intake: await projectAidtIntake(operation.stage, operation.entityId, operation.turns, operation.interviews) };
  })
  .addNode("validateSources", async state => { await saveOperations(state).validateSources(state.current); return {}; })
  .addNode("validateContent", async state => { await saveOperations(state).validateContent(state.current); return {}; })
  .addNode("validateReport", async state => { await saveOperations(state).validateReport(state.current); return {}; })
  .addNode("locateGuideField", ({ operation }) => {
    if (operation.kind !== "guide") throw new Error("Expected an AIDT guide operation");
    const { input } = operation;
    return { guide: readAidtGuideProjection(input, input.record) };
  })
  .addNode("transitionRound", ({operation}) => {
    if (operation.kind !== "guide") throw new Error("Expected a guide round operation");
    const {input} = operation, {command, dialogue} = input;
    const action = command && isRoundCommand(command) ? command.action : dialogue?.roundAction;
    if (!action) throw new AidtStageError("AIDT_STAGE_INVALID");
    return {guide:readAidtGuideProjection(input,transitionGuideRound(input,action,dialogue?.suggestions))};
  })
  .addNode("proposeGuideField", ({ operation, guide }) => {
    if (operation.kind !== "guide" || !guide) throw new Error("Expected a located AIDT guide field");
    return { guide: proposeAidtGuideField(operation.input, guide) };
  })
  .addNode("confirmGuideField", ({ operation, guide }) => {
    if (operation.kind !== "guide" || !guide) throw new Error("Expected a located AIDT guide field");
    return { guide: confirmAidtGuideField(operation.input, guide) };
  })
  .addNode("applyGuideMessage", ({ operation, guide }) => {
    if (operation.kind !== "guide" || !guide) throw new Error("Expected a located AIDT guide field");
    return { guide: applyAidtGuideMessage(operation.input, guide) };
  })
  .addConditionalEdges(START, ({ operation }) => {
    if (operation.kind === "guide") return "locateGuideField";
    return operation.kind === "intake" ? "resolveIntake" : "validateSources";
  }, ["resolveIntake", "validateSources", "locateGuideField"])
  .addConditionalEdges("locateGuideField", ({ operation }) => {
    const action = operation.kind === "guide" ? operation.input.command?.action : undefined;
    if (operation.kind === "guide" && operation.input.command && (isRoundCommand(operation.input.command) || operation.input.dialogue?.roundAction)) return "transitionRound";
    if (action === "propose") return "proposeGuideField";
    if (action === "confirm") return "confirmGuideField";
    return action === "message" ? "applyGuideMessage" : END;
  }, ["transitionRound","proposeGuideField", "confirmGuideField", "applyGuideMessage", END])
  .addEdge("transitionRound", END)
  .addEdge("proposeGuideField", END)
  .addEdge("confirmGuideField", END)
  .addEdge("applyGuideMessage", END)
  .addEdge("resolveIntake", END)
  .addEdge("validateSources", "validateContent")
  .addEdge("validateContent", "validateReport")
  .addEdge("validateReport", END)
  .compile({ name: "aidt-step" });

const workshop = new StateGraph(WorkshopState)
  .addNode("evaluateConfirmedStages", async ({ operation }) => {
    if (operation.kind !== "progress") throw new Error("Expected an AIDT progress operation");
    const { stages } = operation;
    const completed: number[] = [];
    const unlocked: number[] = [];
    for (const id of [1, 2, 3, 4, 5, 6, 7]) {
      unlocked.push(id);
      const stage = stages[id];
      if (!stage || operation.pending.includes(id)
        || stage.sourceStageRevisions.some(source => stages[source.stageId]?.revision !== source.revision)
        || !await aidtStageHasConfirmation(stage, stages)) break;
      completed.push(id);
    }
    return { completed, unlocked };
  })
  .addNode("readReceipt", async state => ({ result: await saveOperations(state).readReceipt() }))
  .addNode("loadRevision", async state => ({ current: await saveOperations(state).readCurrent() }))
  .addNode("validatePrerequisites", async state => {
    await saveOperations(state).validatePrerequisites(state.current);
    return {};
  })
  .addNode("runStep", step)
  .addNode("appendRevision", async state => ({ result: await saveOperations(state).append(state.current) }))
  .addConditionalEdges(START, ({ operation }) => {
    switch (operation.kind) {
      case "progress": return "evaluateConfirmedStages";
      case "guide":
      case "intake": return "runStep";
      case "save": return "readReceipt";
    }
  }, ["readReceipt", "evaluateConfirmedStages", "runStep"])
  .addEdge("evaluateConfirmedStages", END)
  .addConditionalEdges("readReceipt", ({ result }) => result ? END : "loadRevision", [END, "loadRevision"])
  .addEdge("loadRevision", "validatePrerequisites")
  .addEdge("validatePrerequisites", "runStep")
  .addConditionalEdges("runStep", ({ operation }) => operation.kind === "save" ? "appendRevision" : END, [END, "appendRevision"])
  .addEdge("appendRevision", END)
  .compile({ name: "aidt-workshop" });

const invokeWorkshop = (operation: Operation) =>
  workshop.invoke({ operation, current: null, result: null, completed: [], unlocked: [], intake: null, guide: null });

/** The repository transaction owns persistence, including the idempotency receipt. */
export async function runAidtStageSave(operations: SaveOperations): Promise<SaveResult> {
  const { result } = await invokeWorkshop({ kind: "save", operations });
  if (!result) throw new Error("AIDT save workflow finished without a result");
  return result;
}

export async function readAidtWorkshopProgress(stages: Revisions, pending: readonly number[] = []) {
  const { completed, unlocked } = await invokeWorkshop({ kind: "progress", stages, pending });
  return { completed: new Set(completed), unlocked: new Set(unlocked) };
}

export async function readAidtStageIntake(stage: SharedStageValue, entityId: string, turns: AidtIntakeTurns, interviews?: SharedStageValue): Promise<AidtIntakeState> {
  const { intake } = await invokeWorkshop({ kind: "intake", stage, entityId, turns, interviews });
  if (!intake) throw new Error("AIDT intake workflow finished without a result");
  return intake;
}

export async function runAidtGuide(input: AidtGuideInput): Promise<AidtGuideProjection> {
  if (input.command && isRoundCommand(input.command) && input.command.expectedArtifactRevision !== input.artifactRevision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  if (input.command && input.command.expectedRevision !== input.record.revision) throw new AidtStageError("AIDT_STAGE_REVISION_CONFLICT");
  const { guide } = await invokeWorkshop({ kind: "guide", input });
  if (!guide) throw new Error("AIDT guide workflow finished without a result");
  return guide;
}

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { aidtStageHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import type { AidtIntakeState, SharedStageValue } from "@repo/contracts/aidt-stages";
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
  | { kind: "intake"; stage: SharedStageValue; entityId: string; turns: AidtIntakeTurns; interviews?: SharedStageValue };

const WorkshopState = Annotation.Root({
  operation: Annotation<Operation>(),
  current: Annotation<SharedStageValue | null>(),
  result: Annotation<SaveResult | null>(),
  completed: Annotation<readonly number[]>(),
  unlocked: Annotation<readonly number[]>(),
  intake: Annotation<AidtIntakeState | null>(),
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
  .addConditionalEdges(START, ({ operation }) => operation.kind === "intake" ? "resolveIntake" : "validateSources", ["resolveIntake", "validateSources"])
  .addEdge("resolveIntake", END)
  .addEdge("validateSources", "validateContent")
  .addEdge("validateContent", "validateReport")
  .addEdge("validateReport", END)
  .compile();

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
      case "intake": return "runStep";
      case "save": return "readReceipt";
    }
  }, ["readReceipt", "evaluateConfirmedStages", "runStep"])
  .addEdge("evaluateConfirmedStages", END)
  .addConditionalEdges("readReceipt", ({ result }) => result ? END : "loadRevision", [END, "loadRevision"])
  .addEdge("loadRevision", "validatePrerequisites")
  .addEdge("validatePrerequisites", "runStep")
  .addConditionalEdges("runStep", ({ operation }) => operation.kind === "intake" ? END : "appendRevision", [END, "appendRevision"])
  .addEdge("appendRevision", END)
  .compile();

const invokeWorkshop = (operation: Operation) =>
  workshop.invoke({ operation, current: null, result: null, completed: [], unlocked: [], intake: null });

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

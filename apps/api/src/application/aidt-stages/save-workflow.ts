import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { aidtStageHasConfirmation } from "@repo/contracts/aidt-workshop/completion";
import type { SharedStageValue } from "@repo/contracts/aidt-stages";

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

const WorkshopState = Annotation.Root({
  operation: Annotation<{ kind: "save"; operations: SaveOperations } | { kind: "progress"; stages: Revisions }>(),
  current: Annotation<SharedStageValue | null>(),
  result: Annotation<SaveResult | null>(),
  completed: Annotation<readonly number[]>(),
  unlocked: Annotation<readonly number[]>(),
});

function saveOperations(state: typeof WorkshopState.State): SaveOperations {
  if (state.operation.kind !== "save") throw new Error("Expected an AIDT save operation");
  return state.operation.operations;
}

const step = new StateGraph(WorkshopState)
  .addNode("validateSources", async state => { await saveOperations(state).validateSources(state.current); return {}; })
  .addNode("validateContent", async state => { await saveOperations(state).validateContent(state.current); return {}; })
  .addNode("validateReport", async state => { await saveOperations(state).validateReport(state.current); return {}; })
  .addEdge(START, "validateSources")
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
      if (!stage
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
  .addNode("validateStep", step)
  .addNode("appendRevision", async state => ({ result: await saveOperations(state).append(state.current) }))
  .addConditionalEdges(START, ({ operation }) => operation.kind === "save" ? "readReceipt" : "evaluateConfirmedStages", ["readReceipt", "evaluateConfirmedStages"])
  .addEdge("evaluateConfirmedStages", END)
  .addConditionalEdges("readReceipt", ({ result }) => result ? END : "loadRevision", [END, "loadRevision"])
  .addEdge("loadRevision", "validatePrerequisites")
  .addEdge("validatePrerequisites", "validateStep")
  .addEdge("validateStep", "appendRevision")
  .addEdge("appendRevision", END)
  .compile();

/** The repository transaction owns persistence, including the idempotency receipt. */
export async function runAidtStageSave(operations: SaveOperations): Promise<SaveResult> {
  const { result } = await workshop.invoke({ operation: { kind: "save", operations }, current: null, result: null, completed: [], unlocked: [] });
  if (!result) throw new Error("AIDT save workflow finished without a result");
  return result;
}

export async function readAidtWorkshopProgress(stages: Revisions) {
  const { completed, unlocked } = await workshop.invoke({ operation: { kind: "progress", stages }, current: null, result: null, completed: [], unlocked: [] });
  return { completed: new Set(completed), unlocked: new Set(unlocked) };
}

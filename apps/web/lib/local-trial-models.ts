import { evaluateEightModelStatusPayload } from "./eight-model-readiness";
import { LOCAL_MODEL_LAB_SPECS, type LocalModelLabSpec } from "./local-model-lab-specs";
import { getDrawingRuntimeReady, type CoreModelsStatusPayload } from "./model-routing-policy";

export type TrialModel = Pick<LocalModelLabSpec, "id" | "name" | "visualKind" | "samplePrompts" | "runtimeEngine"> & {
  state: "ready" | "runtime" | "isolated" | "missing" | "downloading" | "verifying" | "failedCheck";
  customOllama?: boolean;
};

/** Availability only. Passing requires an actual result from this model in this session. */
export function localTrialModels(status: CoreModelsStatusPayload): TrialModel[] {
  const { voice } = status;
  const { items } = evaluateEightModelStatusPayload(status);
  const models = LOCAL_MODEL_LAB_SPECS.map((spec): TrialModel => {
    const entry = items.find(item => item.modelId === spec.id);
    const kind = spec.visualKind;
    const engine = kind === "tts" ? voice?.ttsEngine : kind === "stt" ? voice?.sttEngine : null;
    const missingRuntime = ((kind === "llm" || kind === "embedding") && status.ollama_running === false)
      || (kind === "flux2" && getDrawingRuntimeReady(status) === false)
      || (kind === "stt" && voice?.sttReady === false) || (kind === "tts" && voice?.ttsReady === false)
      || (engine && engine !== spec.id);
    let state: TrialModel["state"] = entry?.health === "failed" ? "failedCheck" : entry?.health ?? "missing";
    if (state === "ready" && (missingRuntime || (entry?.matchedSourceId !== spec.id && engine !== spec.id))) {
      state = "runtime";
    }
    if ((kind === "llm" || kind === "embedding") && status.models?.length && !status.models.includes(spec.id)
      && state === "ready") state = "missing";
    if (state === "missing" && status.ollama_running === false && (kind === "llm" || kind === "embedding")) {
      state = "runtime";
    }
    if (kind === "stt" && status.isolated_mode && state === "ready") state = "isolated";
    return { ...spec, state };
  });
  // When the active speech engine is an older pack, let users test that actual
  // engine without reporting the managed replacement as verified.
  for (const [visualKind, id, ready] of [
    ["stt", voice?.sttEngine, voice?.sttReady],
    ["tts", voice?.ttsEngine, voice?.ttsReady],
  ] as const) {
    if (!ready || !id || models.some(model => model.id === id)) continue;
    const state = visualKind === "stt" && status.isolated_mode ? "isolated" : "ready";
    models.push({ id, name: id, runtimeEngine: id, visualKind, state, samplePrompts: [] });
  }
  // /api/tags includes user-installed models beyond the managed catalog.
  // Core checks local weights and capability before sending any test input.
  for (const id of new Set(status.models)) {
    if (typeof id !== "string" || !id || /cloud/i.test(id) || models.some(model => model.id === id)) continue;
    models.push({
      id, name: id, customOllama: true, runtimeEngine: "Ollama", samplePrompts: [],
      visualKind: /embed|\bbge\b|\be5\b/i.test(id) ? "embedding" : "llm",
      state: status.ollama_running === false ? "runtime" : "ready",
    });
  }
  return models;
}

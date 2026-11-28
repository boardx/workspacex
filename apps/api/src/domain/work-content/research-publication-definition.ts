import { W001 } from "./definitions/W001";
import { toResearchRuntimeDefinition } from "./workflow-definition";

/** New version: never mutate the published v1 initiator-only approval / side-effect declaration. */
export function researchPublicationDefinition() {
  const definition = toResearchRuntimeDefinition({ ...W001, version: 2 });
  return { ...definition, stages: definition.stages.map(stage => stage.stageId === "review_brief"
    ? { ...stage, humanGate: { approverRoles: ["admin"], approverUserIds: [], allowSelfApproval: false, onDenyStageId: null } }
    : stage.stageId === "publish" ? { ...stage, capabilityCategories: ["artifact.write" as const], sideEffect: "write" as const } : stage) };
}

/** Keep v1/v2 immutable; the real role entry needs a question before starting. */
export function researchInputDefinition() {
  const definition = researchPublicationDefinition();
  return { ...definition, version: 3, graphRef: "research-to-brief:3", inputSchema: {
    type: "object", required: ["question"], properties: {
      question: { type: "string", title: "研究问题", minLength: 1, maxLength: 2000 },
    },
  } };
}

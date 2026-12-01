import { WorkGateStatus } from "@repo/contracts/work-eval";
import { buildOfficialAgentRolePack } from "../../../api/src/domain/agent/official-role-packs";

export const D002_S003_DIGEST = "7b5be5eda90cc8e90e484d57166604dd406e43a06ed570510a2b06cc36bbd7bd";

export function currentD002S003Coordinate() {
  const role = buildOfficialAgentRolePack().agents.find(entry => entry.roleRef === "D002");
  const coordinate = role?.authoredSkillBindings?.find(entry => entry.stableId === "S003");
  return role && coordinate ? { stableName: role.stableName, coordinate } : null;
}

export function assertD002S003SignedCoordinate(current = currentD002S003Coordinate()) {
  if (current?.coordinate.stableId !== "S003" || current.coordinate.stableName !== "enterprise-search" ||
    current.coordinate.contentDigest !== D002_S003_DIGEST) throw new Error("D002_S003_SIGNED_COORDINATE_NOT_READY");
  return current;
}

export function assertD002S003InstalledBinding(row: {
  agent_id: string; agent_version_id: string; skill_id: string; skill_version_id: string;
  semantic_label: string; content_digest: string; channel: string; published: boolean; status: unknown;
} | undefined) {
  if (!row || row.semantic_label !== "1.0.1" || row.content_digest !== D002_S003_DIGEST
    || row.channel !== "verified" || !row.published) throw new Error("D002_S003_INSTALLED_BINDING_NOT_READY");
  const parsed = WorkGateStatus.safeParse(row.status);
  if (!parsed.success || parsed.data.stableId !== "S003" || parsed.data.subjectVersionDigest !== `sha256:${D002_S003_DIGEST}`
    || !parsed.data.evidenceReportPath || parsed.data.gates.some(gate => gate.outcome !== "pass")) {
    throw new Error("D002_S003_EXACT_GATE_NOT_READY");
  }
  return row;
}

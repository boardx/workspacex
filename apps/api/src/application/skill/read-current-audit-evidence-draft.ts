import { AuditEvidenceWithFinanceOutput, AuditEvidenceWithFinanceRequest } from "@repo/contracts/audit-evidence-candidate";
import type { PinnedSkillContent } from "../agent-run/ports";
import {
  auditEvidenceProfile, matchesAuditEvidenceTrialOutput, prepareAuditEvidenceTrial,
} from "./prepare-audit-evidence-trial";
import type { TrialRunRow } from "./trial-run-async-ports";

const draftFile = "audit-evidence-draft.json";

export function requestsCurrentFourEvidenceDraft(row: TrialRunRow): boolean {
  if (row.status !== "succeeded" || !row.artifacts.some(artifact => artifact.name === draftFile)) return false;
  try {
    return JSON.parse(row.sampleInput)?.compatibility === "W038-audit-evidence-v3";
  } catch {
    return false;
  }
}

/** Read the actor's pending draft only while the four exact inputs and their source grants are current. */
export async function readCurrentAuditEvidenceDraft(
  deps: Parameters<typeof prepareAuditEvidenceTrial>[0],
  actor: Parameters<typeof prepareAuditEvidenceTrial>[1],
  row: TrialRunRow,
  skill: PinnedSkillContent,
) {
  try {
    if (row.actorId !== actor.userId || row.versionId !== skill.versionId || row.status !== "succeeded" ||
        row.artifacts.length !== 1 || auditEvidenceProfile(skill) !== "v3" ||
        !AuditEvidenceWithFinanceRequest.safeParse(JSON.parse(row.sampleInput)).success) return null;
    const [artifact] = row.artifacts;
    if (artifact?.name !== draftFile || artifact.objectKey !== `skill-trial-runs/${row.id}/${draftFile}`) return null;

    const prepared = await prepareAuditEvidenceTrial(deps, actor, row.sampleInput, "v3");
    if (!prepared || !("financeLedgerDraft" in prepared)) return null;
    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144) return null;
    if (!matchesAuditEvidenceTrialOutput("v3", prepared, [{
      name: draftFile, sizeBytes: bytes.length, contentBase64: Buffer.from(bytes).toString("base64"),
    }])) return null;
    return AuditEvidenceWithFinanceOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    return null;
  }
}

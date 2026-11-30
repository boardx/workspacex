import { AuditEvidenceWithFinanceOutput, AuditEvidenceWithFinanceRequest } from "@repo/contracts/audit-evidence-candidate";
import { AuditExceptionIndexOutput, AuditExceptionIndexRequest } from "@repo/contracts/audit-exception-index-candidate";
import type { PinnedSkillContent } from "../agent-run/ports";
import {
  auditEvidenceProfile, matchesAuditEvidenceTrialOutput, prepareAuditEvidenceTrial,
} from "./prepare-audit-evidence-trial";
import type { TrialRunRow } from "./trial-run-async-ports";

const readProfiles = {
  v3: { name: "audit-evidence-draft.json", request: AuditEvidenceWithFinanceRequest, output: AuditEvidenceWithFinanceOutput },
  v4: { name: "exception-index.json", request: AuditExceptionIndexRequest, output: AuditExceptionIndexOutput },
};
function requestedProfile(row: TrialRunRow): keyof typeof readProfiles | null {
  if (row.status !== "succeeded") return null;
  try {
    const parsed = JSON.parse(row.sampleInput);
    if (parsed?.compatibility === "W038-audit-evidence-v3" && row.artifacts.some(file => file.name === readProfiles.v3.name)) return "v3";
    if (parsed?.compatibility === "W038-audit-evidence-v4" && row.artifacts.some(file => file.name === readProfiles.v4.name)) return "v4";
    return null;
  } catch {
    return null;
  }
}

export function requestsCurrentFourEvidenceDraft(row: TrialRunRow): boolean {
  return requestedProfile(row) !== null;
}

/** Read the actor's pending draft only while the four exact inputs and their source grants are current. */
export async function readCurrentAuditEvidenceDraft(
  deps: Parameters<typeof prepareAuditEvidenceTrial>[0],
  actor: Parameters<typeof prepareAuditEvidenceTrial>[1],
  row: TrialRunRow,
  skill: PinnedSkillContent,
) {
  try {
    const profile = requestedProfile(row);
    if (profile === null || row.actorId !== actor.userId || row.versionId !== skill.versionId ||
        row.artifacts.length !== 1 || auditEvidenceProfile(skill) !== profile) return null;
    const { name, request, output } = readProfiles[profile];
    if (!request.safeParse(JSON.parse(row.sampleInput)).success) return null;
    const [artifact] = row.artifacts;
    if (artifact?.name !== name || artifact.objectKey !== `skill-trial-runs/${row.id}/${name}`) return null;

    const prepared = await prepareAuditEvidenceTrial(deps, actor, row.sampleInput, profile);
    if (!prepared || !("financeLedgerDraft" in prepared)) return null;
    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144) return null;
    if (!matchesAuditEvidenceTrialOutput(profile, prepared, [{
      name, sizeBytes: bytes.length, contentBase64: Buffer.from(bytes).toString("base64"),
    }])) return null;
    return output.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    return null;
  }
}

import { createHash } from "node:crypto";
import { BoundModelAuditOutput, BoundReconciliationOutput } from "@repo/contracts/audit-checks-candidate";
import { AuditEvidenceInput, AuditEvidenceRequest, AuditEvidenceWithDocumentInput, AuditEvidenceWithDocumentRequest } from "@repo/contracts/audit-evidence-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { isExactAuditChecksSourceCandidate, readAuditChecksInput } from "./prepare-audit-checks-trial";
import { readCurrentDocumentReviewDraft } from "./prepare-document-review-trial";
import type { SkillTrialRunStore } from "./trial-run-async-ports";

const profileByDigest = new Map<string, "v1" | "v2">([
  ["8726aa9190de859096ab8c2f22d66ce73757891374a99ede53b785580c6f0ea3", "v1"],
  ["2185e146e3e6292a5f3a7081831ba2ed1fa5707643ca47a7282d87ae25e60fad", "v2"],
]);

export function auditEvidenceProfile(skill: PinnedSkillContent) {
  const pkg = skill.package;
  if (skill.stableName !== "audit-support" || !pkg || pkg.versionId !== skill.versionId) return null;
  const digest = workSkillSourceContentDigest(pkg.files.map(file => ({
    path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
  })));
  return profileByDigest.get(digest) ?? null;
}

type AuditEvidenceTrialInput = z.infer<typeof AuditEvidenceInput> | z.infer<typeof AuditEvidenceWithDocumentInput>;

export async function prepareAuditEvidenceTrial(
  deps: {
    sources: CurrentProjectSourceBytes;
    store: Pick<SkillTrialRunStore, "findForActor">;
    runs: Pick<AgentRunStore, "readPinnedSkills">;
    objects: Pick<ObjectStore, "get">;
  },
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
  profile: "v1" | "v2",
): Promise<AuditEvidenceTrialInput | null> {
  try {
    const schema = profile === "v2" ? AuditEvidenceWithDocumentRequest : AuditEvidenceRequest;
    const request = schema.parse(JSON.parse(sampleInput));
    const { projectId, reconciliation, modelAudit } = request;
    const read = async (receipt: typeof reconciliation, stableName: "reconciliation" | "model-audit") => {
      const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: receipt.trialRunId });
      if (row?.status !== "succeeded" || row.versionId !== receipt.versionId || row.artifacts.length !== 1) return null;
      const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
      if (!skill || skill.stableName !== stableName || !isExactAuditChecksSourceCandidate(skill)) return null;
      const artifact = row.artifacts[0]!;
      const name = `${stableName}-draft.json`;
      if (artifact.name !== name || artifact.objectKey !== `skill-trial-runs/${row.id}/${name}`) return null;
      const bytes = await deps.objects.get(artifact.objectKey);
      if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
          createHash("sha256").update(bytes).digest("hex") !== receipt.sha256) return null;
      const raw: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      const schema = stableName === "reconciliation" ? BoundReconciliationOutput : BoundModelAuditOutput;
      const draft = schema.parse(raw);
      if (draft.sources.projectId !== projectId) return null;
      const prepared = await readAuditChecksInput(deps.sources, actor, stableName, row.sampleInput);
      if (!prepared || JSON.stringify(prepared.input.sources) !== JSON.stringify(draft.sources)) return null;
      return draft;
    };
    const [reconciliationDraft, modelAuditDraft] = await Promise.all([
      read(reconciliation, "reconciliation"), read(modelAudit, "model-audit"),
    ]);
    const aggregate = { projectId, reconciliation, modelAudit, reconciliationDraft, modelAuditDraft };
    if (!("documentReview" in request)) return AuditEvidenceInput.parse(aggregate);
    const documentReview = request.documentReview;
    const review = await readCurrentDocumentReviewDraft(deps, { ...actor, projectId }, {
      trialRunId: documentReview.trialRunId,
      versionId: documentReview.versionId,
      expectedSha256: documentReview.sha256,
    });
    if (!review) return null;
    return AuditEvidenceWithDocumentInput.parse({ ...aggregate, documentReview, documentReviewDraft: review.draft });
  } catch {
    return null;
  }
}

export function auditEvidenceTrialScript(input: AuditEvidenceTrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/prepare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'audit-evidence-draft.json'), JSON.stringify(method.prepare(input)));",
    "console.log('Audit evidence draft saved; human review required.');",
    "```",
  ].join("\n");
}

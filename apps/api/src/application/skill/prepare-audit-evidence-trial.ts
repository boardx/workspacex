import { createHash } from "node:crypto";
import { BoundModelAuditOutput, BoundReconciliationOutput } from "@repo/contracts/audit-checks-candidate";
import { AuditEvidenceInput, AuditEvidenceOutput, AuditEvidenceRequest, AuditEvidenceWithDocumentInput, AuditEvidenceWithDocumentOutput, AuditEvidenceWithDocumentRequest, AuditEvidenceWithFinanceInput, AuditEvidenceWithFinanceOutput, AuditEvidenceWithFinanceRequest } from "@repo/contracts/audit-evidence-candidate";
import { AuditExceptionIndexRequest } from "@repo/contracts/audit-exception-index-candidate";
import { FinanceLedgerOutput } from "@repo/contracts/data-validation-finance";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { isExactAuditChecksSourceCandidate, readAuditChecksInput } from "./prepare-audit-checks-trial";
import { isExactFinanceLedgerCandidate, prepareFinanceLedgerTrial } from "./prepare-data-validation-finance-trial";
import { readCurrentDocumentReviewDraft } from "./prepare-document-review-trial";
import type { SkillTrialRunStore } from "./trial-run-async-ports";
import { matchesAuditExceptionIndex } from "./verify-audit-exception-index";
import { matchesAuditFinanceBridge } from "./verify-audit-finance-bridge";
import { matchesAuditModelSums } from "./verify-audit-model-sums";
import { matchesAuditReconciliation } from "./verify-audit-reconciliation";

type AuditEvidenceProfile = "v1" | "v2" | "v3" | "v4";
const profileByDigest = new Map<string, AuditEvidenceProfile>([
  ["8726aa9190de859096ab8c2f22d66ce73757891374a99ede53b785580c6f0ea3", "v1"],
  ["2185e146e3e6292a5f3a7081831ba2ed1fa5707643ca47a7282d87ae25e60fad", "v2"],
  ["3a9e0ae3d6652b60df8cd8c891c5969ac50caf715d5888f754db8d3bade7a05d", "v3"],
  ["b39a1179431b6f5541b4cc40e68a322802138a04eff4f19de22bf4fcf807f532", "v4"],
]);

export function auditEvidenceProfile(skill: PinnedSkillContent) {
  const pkg = skill.package;
  if (skill.stableName !== "audit-support" || !pkg || pkg.versionId !== skill.versionId) return null;
  const digest = workSkillSourceContentDigest(pkg.files.map(file => ({
    path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
  })));
  return digest === null ? null : profileByDigest.get(digest) ?? null;
}

export type AuditEvidenceTrialInput = z.infer<typeof AuditEvidenceInput> | z.infer<typeof AuditEvidenceWithDocumentInput> | z.infer<typeof AuditEvidenceWithFinanceInput>;

export async function prepareAuditEvidenceTrial(
  deps: {
    sources: CurrentProjectSourceBytes;
    store: Pick<SkillTrialRunStore, "findForActor">;
    runs: Pick<AgentRunStore, "readPinnedSkills">;
    objects: Pick<ObjectStore, "get">;
  },
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
  profile: AuditEvidenceProfile,
): Promise<AuditEvidenceTrialInput | null> {
  try {
    const schemas = {
      v1: AuditEvidenceRequest, v2: AuditEvidenceWithDocumentRequest, v3: AuditEvidenceWithFinanceRequest,
      v4: AuditExceptionIndexRequest,
    };
    const schema = schemas[profile];
    const request = schema.parse(JSON.parse(sampleInput));
    const { projectId, reconciliation, modelAudit } = request;
    if (request.compatibility === "W038-audit-evidence-v4" && new Set([
      reconciliation.trialRunId, modelAudit.trialRunId, request.documentReview.trialRunId, request.financeLedger.trialRunId,
    ]).size !== 4) return null;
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
      if (prepared.filename === "model-audit-draft.json" &&
          !matchesAuditModelSums(prepared.input, BoundModelAuditOutput.parse(draft))) return null;
      if (prepared.filename === "reconciliation-draft.json" &&
          !matchesAuditReconciliation(prepared.input, BoundReconciliationOutput.parse(draft))) return null;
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
    const withReview = { ...aggregate, documentReview, documentReviewDraft: review.draft };
    if (!("financeLedger" in request)) return AuditEvidenceWithDocumentInput.parse(withReview);

    const financeLedger = request.financeLedger;
    const financeRow = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: financeLedger.trialRunId });
    if (financeRow?.status !== "succeeded" || financeRow.versionId !== financeLedger.versionId || financeRow.artifacts.length !== 1) return null;
    const [financeSkill] = await deps.runs.readPinnedSkills(actor.orgId, [financeRow.versionId]);
    if (!financeSkill || !isExactFinanceLedgerCandidate(financeSkill)) return null;
    const financeArtifact = financeRow.artifacts[0]!;
    const financeName = "finance-ledger-draft.json";
    if (financeArtifact.name !== financeName || financeArtifact.objectKey !== `skill-trial-runs/${financeRow.id}/${financeName}`) return null;
    const financeBytes = await deps.objects.get(financeArtifact.objectKey);
    if (!financeBytes || financeBytes.length !== financeArtifact.sizeBytes || financeBytes.length > 262144 ||
        createHash("sha256").update(financeBytes).digest("hex") !== financeLedger.sha256) return null;
    const financeLedgerDraft = FinanceLedgerOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(financeBytes)));
    if (financeLedgerDraft.sources.projectId !== projectId) return null;
    const preparedFinance = await prepareFinanceLedgerTrial(deps.sources, actor, financeRow.sampleInput);
    if (!preparedFinance || JSON.stringify(preparedFinance.sources) !== JSON.stringify(financeLedgerDraft.sources) ||
        preparedFinance.currency !== financeLedgerDraft.currency || preparedFinance.period !== financeLedgerDraft.period ||
        preparedFinance.pbc.length !== financeLedgerDraft.snapshots.pbc || preparedFinance.ledger.length !== financeLedgerDraft.snapshots.ledger ||
        !matchesAuditFinanceBridge(preparedFinance, financeLedgerDraft)) return null;
    return AuditEvidenceWithFinanceInput.parse({ ...withReview, financeLedger, financeLedgerDraft });
  } catch {
    return null;
  }
}

function auditEvidenceFilename(profile: AuditEvidenceProfile) {
  return profile === "v4" ? "exception-index.json" : "audit-evidence-draft.json";
}

export function auditEvidenceTrialScript(input: AuditEvidenceTrialInput, profile: AuditEvidenceProfile): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/prepare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, "${auditEvidenceFilename(profile)}"), JSON.stringify(method.prepare(input)));`,
    "console.log('Audit evidence draft saved; human review required.');",
    "```",
  ].join("\n");
}

export function matchesAuditEvidenceTrialOutput(
  profile: AuditEvidenceProfile,
  input: AuditEvidenceTrialInput,
  files: readonly { readonly name: string; readonly contentBase64: string; readonly sizeBytes: number }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== auditEvidenceFilename(profile)) return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const raw: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (profile === "v4") return matchesAuditExceptionIndex(input, raw);
    const schemas = {
      v1: { input: AuditEvidenceInput, output: AuditEvidenceOutput },
      v2: { input: AuditEvidenceWithDocumentInput, output: AuditEvidenceWithDocumentOutput },
      v3: { input: AuditEvidenceWithFinanceInput, output: AuditEvidenceWithFinanceOutput },
    };
    const schema = schemas[profile];
    const output = schema.output.parse(raw);
    return JSON.stringify(schema.input.strip().parse(output)) === JSON.stringify(schema.input.parse(input));
  } catch {
    return false;
  }
}

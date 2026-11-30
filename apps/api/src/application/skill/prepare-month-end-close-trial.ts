import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { FinanceLedgerOutput } from "@repo/contracts/data-validation-finance";
import { BoundMonthEndCloseInput, BoundMonthEndCloseRequest } from "@repo/contracts/month-end-close-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { isExactFinanceLedgerCandidate, prepareFinanceLedgerTrial } from "./prepare-data-validation-finance-trial";
import type { SkillTrialRunStore } from "./trial-run-async-ports";

const candidateDigest = "f0841e65339190cf71ecffd60c3f65f15138f5769b83e6f4b94cc5ad83af569a";

export function isExactMonthEndCloseSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "month-end-close" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareMonthEndCloseTrial(
  deps: {
    sources: CurrentProjectSourceBytes;
    store: Pick<SkillTrialRunStore, "findForActor">;
    runs: Pick<AgentRunStore, "readPinnedSkills">;
    objects: Pick<ObjectStore, "get">;
  },
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundMonthEndCloseInput> | null> {
  try {
    const { projectId, reconciliation } = BoundMonthEndCloseRequest.parse(JSON.parse(sampleInput));
    const { trialRunId, versionId, sha256 } = reconciliation;
    const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: trialRunId });
    if (row?.id !== trialRunId || row.actorId !== actor.userId || row.status !== "succeeded" || row.versionId !== versionId || row.artifacts.length !== 1) return null;
    const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [versionId]);
    if (!skill || skill.versionId !== versionId || !isExactFinanceLedgerCandidate(skill)) return null;
    const [artifact] = row.artifacts;
    const name = "finance-ledger-draft.json";
    if (!artifact || artifact.name !== name || artifact.objectKey !== `skill-trial-runs/${trialRunId}/${name}`) return null;
    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
        createHash("sha256").update(bytes).digest("hex") !== sha256) return null;

    const draft = FinanceLedgerOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (draft.sources.projectId !== projectId) return null;
    const prepared = await prepareFinanceLedgerTrial(deps.sources, actor, row.sampleInput);
    if (!prepared || prepared.period !== draft.period || prepared.currency !== draft.currency ||
        !isDeepStrictEqual(prepared.sources, draft.sources) ||
        prepared.pbc.length !== draft.snapshots.pbc || prepared.ledger.length !== draft.snapshots.ledger) return null;
    const { pbc, ledger } = draft.sources;
    const statuses = new Map(draft.counts.map(({ reason, count }) => [reason, count]));
    if (statuses.size !== draft.counts.length) return null;
    const exceptionCount = draft.counts.reduce((sum, { count }) => sum + count, 0);
    const unverifiable = (statuses.get("duplicate-key") ?? 0) > 0 || (statuses.get("missing-amount") ?? 0) > 0;
    const expectedStatus = unverifiable ? "unverifiable" : exceptionCount ? "fail" : "pass";
    if (draft.reconciliationStatus !== expectedStatus || exceptionCount > prepared.pbc.length + prepared.ledger.length) return null;
    return BoundMonthEndCloseInput.parse({
      period: draft.period, projectId,
      financeEvidence: { receipt: reconciliation, reconciliationStatus: draft.reconciliationStatus, exceptionCount,
        underlyingSources: { pbc, ledger } },
    });
  } catch {
    return null;
  }
}

export function monthEndCloseTrialScript(input: z.infer<typeof BoundMonthEndCloseInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { prepare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/prepare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'month-end-checklist-draft.json'), JSON.stringify(prepare(input)));",
    "console.log('Close checklist evidence prepared for human review.');",
    "```",
  ].join("\n");
}

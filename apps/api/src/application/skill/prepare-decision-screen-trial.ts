import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { BoundDecisionScreenOutput, DecisionScreenDraftReadInput, BoundDecisionScreenInput, DecisionScreenSourceTrialRequest, SyntheticDecisionScreenInput } from "@repo/contracts/decision-screen-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "c0e3ca4ace2df0ee367e55453a4bfe3f1e944031f6e647644be8e4ae418bf48e";

export function isExactDecisionScreenSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "decision-brief" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareDecisionScreenTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundDecisionScreenInput> | null> {
  try {
    const request = DecisionScreenSourceTrialRequest.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const { projectId, source } = request.data;
    const { metadata, bytes } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256) return null;

    const budgetFile = SyntheticDecisionScreenInput.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (!budgetFile.success) return null;
    const optionIds = new Set(budgetFile.data.options.map(option => option.optionId));
    if (optionIds.size !== budgetFile.data.options.length || !optionIds.has(budgetFile.data.baselineOptionId)) return null;

    const input = BoundDecisionScreenInput.safeParse({
      ...budgetFile.data,
      source: { projectId, artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
    });
    return input.success ? input.data : null;
  } catch {
    return null;
  }
}

export function decisionScreenTrialScript(input: z.infer<typeof BoundDecisionScreenInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/screen.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'budget-screen-draft.json'), JSON.stringify(method.screen(input)));",
    "console.log('Budget screening draft saved; risk assessment remains pending.');",
    "```",
  ].join("\n");
}

export async function readCurrentDecisionScreenDraft(deps: {
  sources: CurrentProjectSourceBytes;
  store: Pick<import("./trial-run-async-ports").SkillTrialRunStore, "findForActor">;
  runs: Pick<AgentRunStore, "readPinnedSkills">;
  objects: Pick<import("../artifact/ports").ObjectStore, "get">;
}, actor: { orgId: OrgId; userId: string; projectId: string }, input: z.infer<typeof DecisionScreenDraftReadInput>) {
  const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: input.trialRunId });
  if (row?.status !== "succeeded" || row.id !== input.trialRunId || row.actorId !== actor.userId ||
      row.versionId !== input.versionId || row.artifacts.length !== 1) return null;
  const [skill, ...extra] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
  if (!skill || extra.length || skill.versionId !== row.versionId || !isExactDecisionScreenSourceCandidate(skill)) return null;

  const request = DecisionScreenSourceTrialRequest.safeParse(parseJson(row.sampleInput));
  if (!request.success || request.data.projectId !== actor.projectId) return null;
  const artifact = row.artifacts[0]!;
  const name = "budget-screen-draft.json";
  if (artifact.name !== name || artifact.objectKey !== `skill-trial-runs/${row.id}/${name}` ||
      artifact.sizeBytes < 1 || artifact.sizeBytes > 262144) return null;
  const prepared = await prepareDecisionScreenTrial(deps.sources, actor, row.sampleInput);
  if (!prepared) return null;
  const bytes = await deps.objects.get(artifact.objectKey);
  if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
      createHash("sha256").update(bytes).digest("hex") !== input.expectedSha256) return null;

  const draft = BoundDecisionScreenOutput.safeParse(parseJson(Buffer.from(bytes).toString("utf8")));
  if (!draft.success) return null;
  if (draft.data.source.projectId !== actor.projectId ||
      draft.data.source.artifactId !== prepared.source.artifactId ||
      draft.data.source.versionId !== prepared.source.versionId ||
      draft.data.source.sha256 !== prepared.source.sha256 ||
      !matchesBudgetScreen(prepared, draft.data)) return null;
  return {
    status: "read" as const,
    receipt: { trialRunId: row.id, versionId: row.versionId, sha256: input.expectedSha256 },
    draft: draft.data,
    budgetSensitivity: budgetThresholdSensitivity(prepared),
  };
}

/** A change to the fixed estimated cost with the cap held constant. It says
 * nothing about option preference, risk, or the probability of the change. */
function budgetThresholdSensitivity(input: z.infer<typeof BoundDecisionScreenInput>) {
  const { budget } = input;
  const options = input.options.map(({ optionId, estimate }) => {
    if (!estimate || estimate.currency !== budget.currency) {
      return {
        optionId, claimRef: estimate?.claimRef ?? null, status: "unknown" as const,
        reason: !estimate ? "missing-estimate" as const : "currency-mismatch" as const,
      };
    }
    const headroomMinorUnits = budget.maxMinorUnits - estimate.minorUnits;
    if (headroomMinorUnits < 0) {
      return { optionId, claimRef: estimate.claimRef, status: "above-limit" as const,
        reductionToReenterMinorUnits: -headroomMinorUnits };
    }
    return { optionId, claimRef: estimate.claimRef, status: "within-limit" as const, headroomMinorUnits,
      increaseToExclusionMinorUnits: budget.maxMinorUnits < Number.MAX_SAFE_INTEGER ? headroomMinorUnits + 1 : null };
  });
  return { scope: "budget-threshold-only" as const, constraintId: budget.constraintId, currency: budget.currency, options };
}

function matchesBudgetScreen(
  input: z.infer<typeof BoundDecisionScreenInput>, draft: z.infer<typeof BoundDecisionScreenOutput>,
): boolean {
  const { budget } = input;
  const survivors: typeof draft.survivors = [];
  const screenedOut: typeof draft.screenedOut = [];
  const openQuestions: string[] = [];
  for (const { optionId, estimate } of input.options) {
    if (!estimate || estimate.currency !== budget.currency) {
      survivors.push({ optionId, constraintSatisfied: "unknown", claimRef: estimate?.claimRef ?? null });
      openQuestions.push(`Provide a ${budget.currency} cost estimate for ${optionId}.`);
    } else if (estimate.minorUnits > budget.maxMinorUnits) {
      screenedOut.push({ optionId, reason: "violates-constraint", constraintId: budget.constraintId,
        claimRef: estimate.claimRef, minorUnits: estimate.minorUnits });
    } else {
      survivors.push({ optionId, constraintSatisfied: true, claimRef: estimate.claimRef });
    }
  }
  if (!survivors.some(option => option.optionId === input.baselineOptionId)) {
    openQuestions.push("Provide a baseline that satisfies the budget constraint.");
  }
  if (survivors.length < 2 || survivors.length > 3) {
    openQuestions.push("Frame a comparison of two or three surviving options with the baseline.");
  }
  return draft.status === (openQuestions.length ? "needs-framing" : "provisional-pending-risk") &&
    isDeepStrictEqual(draft.budget, budget) && isDeepStrictEqual(draft.survivors, survivors) &&
    isDeepStrictEqual(draft.screenedOut, screenedOut) && isDeepStrictEqual(draft.openQuestions, openQuestions);
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}

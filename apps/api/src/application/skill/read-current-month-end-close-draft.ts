import { createHash } from "node:crypto";
import { JournalMonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";
import { z } from "zod";
import type { PinnedSkillContent } from "../agent-run/ports";
import {
  bankMonthEndCloseProfile, matchesBankMonthEndCloseOutput, prepareBankMonthEndCloseTrial,
} from "./prepare-bank-month-end-close-trial";
import type { TrialRunRow } from "./trial-run-async-ports";

const id = z.string().min(1).max(100);
const readReceipt = z.object({
  trialRunId: id, versionId: id, expectedSha256: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();
const draftFile = "month-end-checklist-draft.json";
type Prepare = typeof prepareBankMonthEndCloseTrial;

export function requestsFourControlMonthEndDraft(row: TrialRunRow): boolean {
  if (row.status !== "succeeded" || !row.artifacts.some(file => file.name === draftFile)) return false;
  try {
    return JSON.parse(row.sampleInput)?.compatibility === "S084-finance-with-journal-v1";
  } catch {
    return false;
  }
}

/** Reopen only the exact four-control development draft as its original actor. */
export async function readCurrentMonthEndCloseDraft(
  deps: Parameters<Prepare>[0],
  policy: Parameters<Prepare>[1],
  actor: Parameters<Prepare>[2] & { readonly projectId: string },
  receipt: unknown,
) {
  try {
    const ref = readReceipt.parse(receipt);
    const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: ref.trialRunId });
    if (row?.id !== ref.trialRunId || row.versionId !== ref.versionId) return null;
    const [skill, ...extra] = await deps.runs.readPinnedSkills(actor.orgId, [ref.versionId]);
    if (!skill || extra.length) return null;
    const draft = await readSavedMonthEndCloseDraft(deps, policy, actor, row, skill, ref.expectedSha256);
    return draft ? { status: "read" as const, receipt: ref, draft } : null;
  } catch {
    return null;
  }
}

/** Same content checks for the current actor's trial-detail read, which has no digest query. */
export async function readSavedMonthEndCloseDraft(
  deps: Parameters<Prepare>[0],
  policy: Parameters<Prepare>[1],
  actor: Parameters<Prepare>[2] & { readonly projectId?: string },
  row: TrialRunRow,
  skill: PinnedSkillContent,
  expectedSha256?: string,
) {
  try {
    if (row.actorId !== actor.userId || row.versionId !== skill.versionId || row.status !== "succeeded" ||
        row.artifacts.length !== 1 || bankMonthEndCloseProfile(skill) !== "journal") return null;
    const [artifact] = row.artifacts;
    if (artifact?.name !== draftFile || artifact.objectKey !== `skill-trial-runs/${row.id}/${draftFile}`) return null;

    const prepared = await prepareBankMonthEndCloseTrial(deps, policy, actor, row.sampleInput, "journal");
    if (!prepared || !("journalEvidence" in prepared) ||
        (actor.projectId !== undefined && prepared.projectId !== actor.projectId)) return null;

    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
        (expectedSha256 !== undefined && createHash("sha256").update(bytes).digest("hex") !== expectedSha256)) return null;

    if (!matchesBankMonthEndCloseOutput(prepared, [{ name: draftFile, sizeBytes: bytes.length, contentBase64: Buffer.from(bytes).toString("base64") }])) return null;
    return JournalMonthEndCloseOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    return null;
  }
}

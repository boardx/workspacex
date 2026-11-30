import { createHash } from "node:crypto";
import { JournalMonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";
import { z } from "zod";
import {
  bankMonthEndCloseProfile, matchesBankMonthEndCloseOutput, prepareBankMonthEndCloseTrial,
} from "./prepare-bank-month-end-close-trial";

const id = z.string().min(1).max(100);
const readReceipt = z.object({
  trialRunId: id, versionId: id, expectedSha256: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();

type Prepare = typeof prepareBankMonthEndCloseTrial;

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
    if (row?.id !== ref.trialRunId || row.actorId !== actor.userId || row.versionId !== ref.versionId ||
        row.status !== "succeeded" || row.artifacts.length !== 1) return null;
    const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [ref.versionId]);
    if (!skill || skill.versionId !== ref.versionId || bankMonthEndCloseProfile(skill) !== "journal") return null;

    const prepared = await prepareBankMonthEndCloseTrial(deps, policy, actor, row.sampleInput, "journal");
    if (!prepared || !("journalEvidence" in prepared) || prepared.projectId !== actor.projectId) return null;

    const [artifact] = row.artifacts;
    const name = "month-end-checklist-draft.json";
    if (artifact?.name !== name || artifact.objectKey !== `skill-trial-runs/${row.id}/${name}`) return null;
    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
        createHash("sha256").update(bytes).digest("hex") !== ref.expectedSha256) return null;

    if (!matchesBankMonthEndCloseOutput(prepared, [{ name, sizeBytes: bytes.length, contentBase64: Buffer.from(bytes).toString("base64") }])) return null;
    const draft = JournalMonthEndCloseOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return { status: "read" as const, receipt: ref, draft };
  } catch {
    return null;
  }
}

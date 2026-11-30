import { createHash } from "node:crypto";
import { MeetingNotesTrialRequest } from "@repo/contracts/meeting-notes-candidate";
import { canonicalSkillPackageManifest } from "@repo/contracts/skill-package-manifest";
import { z } from "zod";
import { isExactMeetingNotesCandidate } from "../skill/prepare-meeting-notes-trial";
import { isExactTaskGatesSourceCandidate } from "../skill/prepare-task-gates-source-trial";
import type { OrgId } from "../../domain/org-id";
import { w002TrialComposition, w002TrialCompositionKey, w002TrialId } from "./w002-trial-composition";

type Dependencies = Parameters<typeof w002TrialComposition>[0];
type Actor = { readonly orgId: OrgId; readonly userId: string; readonly projectId: string; readonly runId: string };
type Permission = {
  readonly actor: Actor;
  /** Current approved versions from the caller's existing run scope. */
  readonly allowedVersionIds: readonly string[];
};
const Request = z.discriminatedUnion("method", [
  z.object({ method: z.literal("w002.begin"), input: z.object({
    requestId: z.string().uuid(), notes: MeetingNotesTrialRequest,
  }).strict() }).strict(),
  z.object({ method: z.literal("w002.resume"), input: z.object({
    requestId: z.string().uuid(), notesTrialId: z.string().min(1).max(160),
  }).strict() }).strict(),
]);
const unavailable = () => new Error("DETERMINISTIC_WORK_UNAVAILABLE");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

function scopedRequestId(runId: string, requestId: string): string {
  const digest = hash(JSON.stringify([runId, requestId]));
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

/** Internal dispatch over the already registered deterministic W002 trials.
 * The permission callback belongs to the authorized caller. This service does
 * not mount a native tool, register a public route, or create permissions.
 */
export function deterministicWorkDispatch(
  deps: Dependencies,
  currentPermission: (actor: Actor, method: z.infer<typeof Request>["method"]) => Promise<Permission | null>,
) {
  return async (actor: Actor, raw: unknown) => {
    const parsed = Request.safeParse(raw);
    if (!parsed.success) throw unavailable();
    const request = parsed.data;
    const permission = await currentPermission(actor, request.method);
    if (!permission || permission.actor.orgId !== actor.orgId || permission.actor.userId !== actor.userId ||
        permission.actor.projectId !== actor.projectId || permission.actor.runId !== actor.runId) throw unavailable();

    const versions = [...new Set(permission.allowedVersionIds)];
    const pinned = await deps.runs.readPinnedSkills(actor.orgId, versions);
    const notes = pinned.filter(isExactMeetingNotesCandidate);
    const gates = pinned.filter(isExactTaskGatesSourceCandidate);
    if (notes.length !== 1 || gates.length !== 1) throw unavailable();
    const [producer] = notes;
    const [consumer] = gates;
    if (!producer?.package || !consumer?.package || producer.versionId === consumer.versionId ||
        producer.package.versionId !== producer.versionId || consumer.package.versionId !== consumer.versionId ||
        !versions.includes(producer.versionId) || !versions.includes(consumer.versionId)) throw unavailable();

    const scope = { ...actor, authorizedVersionIds: versions, notesVersionId: producer.versionId, gatesVersionId: consumer.versionId };
    const trial = w002TrialComposition(deps, scope);
    const { requestId } = request.input;
    const internalId = scopedRequestId(actor.runId, requestId);
    if (request.method === "w002.begin") {
      const started = await trial.begin({ requestId: internalId, notes: request.input.notes });
      return { state: "started" as const, checkpoint: { requestId, notesTrialId: started.notesTrialId } };
    }
    const { notesTrialId } = request.input;
    const key = w002TrialCompositionKey(scope, internalId);
    if (notesTrialId !== w002TrialId(scope, "notes", key)) throw unavailable();
    const result = await trial.resume({ requestId: internalId, notesTrialId });
    if (result.status !== "pending-human-review") return { state: "progress" as const, result };

    const { receipt, draft } = result.result;
    if (receipt.trialRunId !== w002TrialId(scope, "gates", key) || receipt.versionId !== consumer.versionId ||
        draft.meetingReceipt.trialRunId !== notesTrialId || draft.meetingReceipt.versionId !== producer.versionId) throw unavailable();
    return {
      state: "pending-human-review" as const,
      output: draft,
      provenance: Object.freeze({
        runId: actor.runId,
        producer: Object.freeze({ ...draft.meetingReceipt, packageSha256: hash(canonicalSkillPackageManifest(producer.package.files)) }),
        consumer: Object.freeze({ ...receipt, packageSha256: hash(canonicalSkillPackageManifest(consumer.package.files)) }),
      }),
    };
  };
}

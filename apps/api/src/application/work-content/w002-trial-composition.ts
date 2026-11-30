import { createHash } from "node:crypto";
import { MeetingNotesTrialRequest } from "@repo/contracts/meeting-notes-candidate";
import { TaskGatesDraftReadInput, TaskGatesSourceRequest } from "@repo/contracts/task-gates-source-candidate";
import { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import {
  isExactMeetingNotesCandidate,
  prepareMeetingNotesTrial,
} from "../skill/prepare-meeting-notes-trial";
import {
  isExactTaskGatesSourceCandidate,
  prepareTaskGatesSourceTrial,
  readCurrentTaskGatesDraft,
} from "../skill/prepare-task-gates-source-trial";
import { submitTrialRun, type SubmitTrialRunDeps } from "../skill/submit-trial-run";

type Scope = {
  readonly orgId: OrgId;
  readonly userId: string;
  readonly projectId: string;
  readonly authorizedVersionIds: readonly string[];
  readonly notesVersionId: string;
  readonly gatesVersionId: string;
};
type Dependencies = Parameters<typeof prepareTaskGatesSourceTrial>[0] & SubmitTrialRunDeps;
const NotesRequest = z.object({ requestId: z.string().uuid(), notes: MeetingNotesTrialRequest }).strict();
const GatesRequest = z.object({ requestId: z.string().uuid(), notesTrialId: TaskGatesDraftReadInput.shape.trialRunId }).strict();
const digest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const unavailable = () => new Error("W002_TRIAL_COMPOSITION_UNAVAILABLE");

/** Internal composition of two existing background trials. The scope is obtained
 * from a trusted caller and supplies the authorized exact versions, never from a
 * request body. Each worker revalidates its source using the existing trial logic.
 */
export function w002TrialComposition(deps: Dependencies, scope: Scope) {
  const { orgId, userId, projectId, notesVersionId, gatesVersionId } = scope;
  const actor = { orgId, userId, projectId };
  const owner = { orgId, actorId: userId };
  const notesFile = "meeting-notes-draft.json";
  const gatesFile = "task-gates-draft.json";

  async function requirePackage(kind: "notes" | "gates") {
    const versionId = kind === "notes" ? notesVersionId : gatesVersionId;
    if (!versionId || !scope.authorizedVersionIds.includes(versionId)) throw unavailable();
    const [skill, ...duplicates] = await deps.runs.readPinnedSkills(orgId, [versionId]);
    const exact = kind === "notes" ? isExactMeetingNotesCandidate : isExactTaskGatesSourceCandidate;
    if (!skill || skill.versionId !== versionId || duplicates.length || !exact(skill)) throw unavailable();
    return versionId;
  }

  async function savedReceipt(id: string, versionId: string, name: string) {
    const row = await deps.store.findForActor({ ...owner, id });
    if (row?.id !== id || row.actorId !== userId || row.versionId !== versionId ||
        row.status !== "succeeded" || row.artifacts.length !== 1) throw unavailable();
    const artifact = row.artifacts[0]!;
    if (artifact.name !== name || artifact.objectKey !== `skill-trial-runs/${id}/${name}` ||
        artifact.sizeBytes < 1 || artifact.sizeBytes > 262144) throw unavailable();
    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.byteLength !== artifact.sizeBytes) throw unavailable();
    return { row, receipt: TaskGatesDraftReadInput.parse({ trialRunId: id, versionId, expectedSha256: digest(bytes) }) };
  }

  async function enqueue(kind: "notes" | "gates", requestId: string, versionId: string, input: object) {
    const sampleInput = JSON.stringify(input);
    const id = `tr_w002_${digest(JSON.stringify([orgId, userId, projectId, kind, requestId]))}`;
    const replay = async () => {
      const row = await deps.store.findForActor({ ...owner, id });
      if (!row) return null;
      if (row.id !== id || row.actorId !== userId || row.versionId !== versionId || row.sampleInput !== sampleInput) throw unavailable();
      return row;
    };
    // Replays are authorization checks too. New submissions use the exact same
    // membership gate in submitTrialRun, immediately before queue insertion.
    await requireMember();
    const prior = await replay();
    if (prior?.status === "queued") deps.executor.kick(orgId);
    if (!prior) {
      try {
        await submitTrialRun({ ...deps, idFor: () => id }, { ...owner, versionId, sampleInput });
      } catch (error) {
        // Two equivalent requests may see no row. The store's unique key picks
        // the winner; the loser can reuse only that actor's exact saved input.
        if ((error as { code?: string } | null)?.code !== "23505") throw error;
        const winner = await replay();
        if (!winner) throw error;
        if (winner.status === "queued") deps.executor.kick(orgId);
      }
    }
    return { trialRunId: id, versionId };
  }

  async function requireMember() {
    if (!await deps.identities.findOrgMembership(userId, orgId)) throw unavailable();
  }

  return {
    async submitNotes(raw: unknown) {
      const request = NotesRequest.safeParse(raw);
      if (!request.success || request.data.notes.projectId !== projectId) throw unavailable();
      await requireMember();
      const versionId = await requirePackage("notes");
      const notes = request.data.notes;
      if (!await prepareMeetingNotesTrial(deps.sources, actor, JSON.stringify(notes))) throw unavailable();
      return enqueue("notes", request.data.requestId, versionId, notes);
    },

    async submitGates(raw: unknown) {
      const request = GatesRequest.safeParse(raw);
      if (!request.success) throw unavailable();
      await requireMember();
      const notesVersion = await requirePackage("notes");
      const versionId = await requirePackage("gates");
      const { receipt: meetingReceipt } = await savedReceipt(request.data.notesTrialId, notesVersion, notesFile);
      const input = { compatibility: "S017-s006-draft-v1", projectId, meetingReceipt };
      if (!await prepareTaskGatesSourceTrial(deps, actor, JSON.stringify(input))) throw unavailable();
      const queued = await enqueue("gates", request.data.requestId, versionId, input);
      return { ...queued, meetingReceipt };
    },

    async readGates(trialRunId: string) {
      await requireMember();
      await requirePackage("notes");
      const versionId = await requirePackage("gates");
      const { row, receipt } = await savedReceipt(TaskGatesDraftReadInput.shape.trialRunId.parse(trialRunId), versionId, gatesFile);
      const request = TaskGatesSourceRequest.safeParse(JSON.parse(row.sampleInput));
      if (!request.success || request.data.projectId !== projectId || request.data.meetingReceipt.versionId !== notesVersionId) throw unavailable();
      const result = await readCurrentTaskGatesDraft(deps, actor, receipt);
      if (!result) throw unavailable();
      return result;
    },
  };
}

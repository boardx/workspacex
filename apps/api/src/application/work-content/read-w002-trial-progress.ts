import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { TaskGatesDraftReadInput, TaskGatesDraftReadOutput, TaskGatesSourceRequest, W002TrialProgress, W002TrialProgressInput } from "@repo/contracts/task-gates-source-candidate";
import { MeetingNotesTrialRequest } from "@repo/contracts/meeting-notes-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import type { ExecutionAuthorityContext, ToolAuthorityReader } from "../agent-run/tool-execution-authority";
import { isExactMeetingNotesCandidate, prepareMeetingNotesTrial } from "../skill/prepare-meeting-notes-trial";
import { isExactTaskGatesSourceCandidate, prepareTaskGatesSourceTrial, readCurrentTaskGatesDraft } from "../skill/prepare-task-gates-source-trial";
import { w002TrialCompositionKey, w002TrialId } from "./w002-trial-composition";

type ReadDeps = Parameters<typeof prepareTaskGatesSourceTrial>[0];
export type W002ProgressAuthority = Pick<ToolAuthorityReader, "withSnapshot">;
const TOOL = "wx_task_gates_draft_read";
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Called after the existing private-author/project callback check. Current pins
 * come only from the authority reader, and the interface has no write or kick.
 */
export async function readW002TrialProgress(
  deps: ReadDeps & { authorityReader: W002ProgressAuthority },
  actor: { orgId: OrgId; userId: string; projectId: string },
  context: ExecutionAuthorityContext,
  input: z.infer<typeof W002TrialProgressInput>,
): Promise<z.infer<typeof W002TrialProgress | typeof TaskGatesDraftReadOutput> | null> {
  if (context.orgId !== actor.orgId) return null;
  try {
    return await deps.authorityReader.withSnapshot({ ...context, toolName: TOOL }, async snapshot => {
      if (!snapshot?.active || !snapshot.leaseValid || snapshot.cancelRequested ||
          snapshot.attemptId !== context.attemptId || snapshot.explicitlyDenied ||
          (snapshot.allowedTools && !snapshot.allowedTools.includes(TOOL))) return null;

      const skills = await deps.runs.readPinnedSkills(actor.orgId, snapshot.skillVersionIds);
      const notes = skills.filter(isExactMeetingNotesCandidate);
      const gates = skills.filter(isExactTaskGatesSourceCandidate);
      if (notes.length !== 1 || gates.length !== 1) return null;
      const { versionId: notesVersionId } = notes[0]!;
      const { versionId: gatesVersionId } = gates[0]!;
      if (notesVersionId === gatesVersionId || !snapshot.skillVersionIds.includes(notesVersionId) ||
          !snapshot.skillVersionIds.includes(gatesVersionId)) return null;

      const requestKey = w002TrialCompositionKey({ notesVersionId, gatesVersionId }, input.requestId);
      const notesTrialId = w002TrialId(actor, "notes", requestKey);
      if (notesTrialId !== input.notesTrialId) return null;

      const find = (id: string) => deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id });
      const source = await find(notesTrialId);
      if (source?.id !== notesTrialId || source.actorId !== actor.userId || source.versionId !== notesVersionId) return null;
      const notesRequest = MeetingNotesTrialRequest.parse(JSON.parse(source.sampleInput));
      if (notesRequest.projectId !== actor.projectId ||
          !await prepareMeetingNotesTrial(deps.sources, actor, source.sampleInput)) return null;
      if (source.status !== "succeeded") {
        return W002TrialProgress.parse({ status: "progress", stage: "notes", state: source.status });
      }

      const gatesTrialId = w002TrialId(actor, "gates", requestKey);
      const next = await find(gatesTrialId);
      if (!next) return { status: "progress", stage: "gates", state: "not-queued" };
      if (next.id !== gatesTrialId || next.actorId !== actor.userId || next.versionId !== gatesVersionId) return null;
      const request = TaskGatesSourceRequest.parse(JSON.parse(next.sampleInput));
      if (request.projectId !== actor.projectId || request.meetingReceipt.trialRunId !== notesTrialId ||
          request.meetingReceipt.versionId !== notesVersionId ||
          !await prepareTaskGatesSourceTrial(deps, actor, next.sampleInput)) return null;
      if (next.status !== "succeeded") {
        return W002TrialProgress.parse({ status: "progress", stage: "gates", state: next.status });
      }

      const name = "task-gates-draft.json";
      const [artifact] = next.artifacts;
      if (next.artifacts.length !== 1 || !artifact || artifact.name !== name ||
          artifact.objectKey !== `skill-trial-runs/${gatesTrialId}/${name}` ||
          artifact.sizeBytes < 1 || artifact.sizeBytes > 262144) return null;
      const bytes = await deps.objects.get(artifact.objectKey);
      if (!bytes || bytes.byteLength !== artifact.sizeBytes) return null;
      const receipt = TaskGatesDraftReadInput.parse({ trialRunId: gatesTrialId, versionId: gatesVersionId, expectedSha256: digest(bytes) });
      const ready = await readCurrentTaskGatesDraft(deps, actor, receipt);
      if (!ready || !isDeepStrictEqual(ready.draft.meetingReceipt, request.meetingReceipt)) return null;
      return input.includeDraft
        ? ready
        : { status: "progress", stage: "gates", state: "pending-human-review" };
    });
  } catch {
    return null;
  }
}

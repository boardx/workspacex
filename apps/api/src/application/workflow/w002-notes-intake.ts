import { MeetingNotesInput } from "@repo/contracts/meeting-notes-candidate";
import { z } from "zod";
import { toOrgId } from "../../domain/org-id";
import { prepareMeetingNotesTrial } from "../skill/prepare-meeting-notes-trial";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import type { StageWork } from "./run-instance";
import type { WorkflowInstanceRepository } from "./workflow-ports";

const source = MeetingNotesInput.shape.source.shape;
const ManualNotesIntake = z.object({
  kind: z.literal("manual"),
  projectId: source.projectId,
  material: z.object({
    kind: z.literal("notes"),
    fileId: source.artifactId,
    fileVersionId: source.versionId,
    expectedSha256: source.sha256,
  }).strict(),
}).strict();

export class W002NotesMaterialRejected extends Error {
  constructor() {
    super("W002_NOTES_MATERIAL_REJECTED");
  }
}

/** Optional W002 intake for manual notes. The stage runner owns durable output and provenance. */
export function w002NotesIntake(deps: {
  instances: Pick<WorkflowInstanceRepository, "find">;
  sources: CurrentProjectSourceBytes;
}): StageWork {
  return async ({ instanceId, stageId, lease, input }) => {
    const request = ManualNotesIntake.safeParse(input);
    if (!request.success || stageId !== "intake" || lease.instanceId !== instanceId) {
      throw new W002NotesMaterialRejected();
    }
    const instance = await deps.instances.find(lease.orgId, instanceId);
    if (!instance || instance.orgId !== lease.orgId || instance.instanceId !== instanceId ||
        instance.workflowKey !== "meeting-to-actions" || instance.triggerKind !== "manual") {
      throw new W002NotesMaterialRejected();
    }
    const { projectId, material } = request.data;
    const notes = await prepareMeetingNotesTrial(deps.sources, {
      orgId: toOrgId(lease.orgId),
      userId: instance.initiatorUserId,
    }, JSON.stringify({
      compatibility: "S006-project-notes-v1",
      projectId,
      source: { versionId: material.fileVersionId, sha256: material.expectedSha256 },
    }));
    if (!notes || notes.source.artifactId !== material.fileId) throw new W002NotesMaterialRejected();

    return {
      label: "Meeting notes source accepted",
      content: { status: "material_ready", materialKind: "notes", source: notes.source },
    };
  };
}

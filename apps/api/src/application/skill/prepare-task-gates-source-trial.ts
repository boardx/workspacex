import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { MeetingNotesTrialRequest, RevisedMeetingNotesOutput } from "@repo/contracts/meeting-notes-candidate";
import { TaskGatesDraftReadInput, TaskGatesSourceOutput, TaskGatesSourceInput, TaskGatesSourceRequest } from "@repo/contracts/task-gates-source-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { readCurrentDecisionScreenDraft } from "./prepare-decision-screen-trial";
import { isExactMeetingNotesCandidate, prepareMeetingNotesTrial } from "./prepare-meeting-notes-trial";

const digest = "a1f622512c91088e0e34349a999fa1767fdf0c61cdac0ff36bc03b80c94d2278";

export function isExactTaskGatesSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "task-extraction" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === digest;
}

export async function prepareTaskGatesSourceTrial(
  deps: Parameters<typeof readCurrentDecisionScreenDraft>[0],
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof TaskGatesSourceInput> | null> {
  try {
    const request = TaskGatesSourceRequest.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const { projectId, meetingReceipt } = request.data;
    const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: meetingReceipt.trialRunId });
    if (row?.status !== "succeeded" || row.versionId !== meetingReceipt.versionId || row.artifacts.length !== 1) return null;
    const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
    if (!skill || !isExactMeetingNotesCandidate(skill)) return null;

    const original = MeetingNotesTrialRequest.safeParse(JSON.parse(row.sampleInput));
    if (!original.success || original.data.projectId !== projectId) return null;
    const artifact = row.artifacts[0]!;
    const name = "meeting-notes-draft.json";
    if (artifact.name !== name || artifact.objectKey !== `skill-trial-runs/${row.id}/${name}`) return null;
    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
        createHash("sha256").update(bytes).digest("hex") !== meetingReceipt.expectedSha256) return null;

    const notes = RevisedMeetingNotesOutput.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (!notes.success) return null;
    const prepared = await prepareMeetingNotesTrial(deps.sources, actor, row.sampleInput);
    if (!prepared || notes.data.source.projectId !== projectId ||
        notes.data.source.artifactId !== prepared.source.artifactId ||
        notes.data.source.versionId !== prepared.source.versionId ||
        notes.data.source.sha256 !== prepared.source.sha256) return null;

    const lines = prepared.text.split(/\r?\n/);
    const citations = [...notes.data.decisions, ...notes.data.commitmentCandidates].flatMap(item => item.evidence);
    if (citations.some(({ id, quote }) => !/^L[1-9]\d*$/.test(id) || lines[Number(id.slice(1)) - 1] !== quote)) return null;
    return TaskGatesSourceInput.parse({ meetingReceipt, notes: notes.data });
  } catch {
    return null;
  }
}

export function taskGatesSourceTrialScript(input: z.infer<typeof TaskGatesSourceInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/gate.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'task-gates-draft.json'), JSON.stringify(method.prepare(input)));",
    "console.log('Commitment gates saved; human review required.');",
    "```",
  ].join("\n");
}

export function matchesTaskGatesSource(
  input: z.infer<typeof TaskGatesSourceInput>,
  draft: z.infer<typeof TaskGatesSourceOutput>,
): boolean {
  if (!isDeepStrictEqual(draft.source, input.notes.source) ||
      !isDeepStrictEqual(draft.meetingReceipt, input.meetingReceipt)) return false;

  const originals = new Map(input.notes.commitmentCandidates.map(item => [item.candidateId, item]));
  const rows = [...draft.candidates, ...draft.excluded];
  if (originals.size !== input.notes.commitmentCandidates.length ||
      rows.length !== originals.size || new Set(rows.map(row => row.candidateId)).size !== rows.length) return false;

  return rows.every(row => {
    const original = originals.get(row.candidateId);
    if (!original || row.evidenceId !== original.evidence[0]?.id ||
        !isDeepStrictEqual(row.evidence, original.evidence[0])) return false;
    return !("deliverable" in row) || (row.deliverable === original.utterance &&
      row.dueAsStated === original.dueAsStated && row.relatedDecisionId === original.relatedDecisionId);
  });
}


export async function readCurrentTaskGatesDraft(
  deps: Parameters<typeof prepareTaskGatesSourceTrial>[0],
  actor: { orgId: OrgId; userId: string; projectId: string },
  receipt: z.infer<typeof TaskGatesDraftReadInput>,
) {
  try {
    const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: receipt.trialRunId });
    if (row?.status !== "succeeded" || row.versionId !== receipt.versionId || row.artifacts.length !== 1) return null;
    const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
    if (!skill || !isExactTaskGatesSourceCandidate(skill)) return null;
    const request = TaskGatesSourceRequest.safeParse(JSON.parse(row.sampleInput));
    if (!request.success || request.data.projectId !== actor.projectId) return null;
    const artifact = row.artifacts[0]!;
    const name = "task-gates-draft.json";
    if (artifact.name !== name || artifact.objectKey !== `skill-trial-runs/${row.id}/${name}`) return null;
    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
        createHash("sha256").update(bytes).digest("hex") !== receipt.expectedSha256) return null;
    const draft = TaskGatesSourceOutput.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (!draft.success) return null;
    const prepared = await prepareTaskGatesSourceTrial(deps, actor, row.sampleInput);
    if (!prepared || !matchesTaskGatesSource(prepared, draft.data)) return null;
    return { status: "read" as const, receipt, draft: draft.data };
  } catch {
    return null;
  }
}

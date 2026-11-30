import { WorkItemDeadlineCandidateInput, WorkItemDeadlineCandidateOutput } from "@repo/contracts/work-item-proposals-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { ObjectStore } from "../artifact/ports";
import { readSourceBoundTrialDraft } from "./read-source-bound-trial-draft";
import type { TrialRunRow } from "./trial-run-async-ports";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "613962bc07435a7f58071c2376d8af808b0f5af920e9d4f374a07b2d935b99f0";
const sourceRef = z.object({
  versionId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const Request = z.object({
  compatibility: z.literal("S142-project-deadlines-v1"),
  proposalFixture: sourceRef,
  calendarFixture: sourceRef.optional(),
}).strict();
export function requestsWorkItemDeadlineTrial(sampleInput: string): boolean {
  try { return JSON.parse(sampleInput)?.compatibility === "S142-project-deadlines-v1"; } catch { return false; }
}

const ProposalFixture = WorkItemDeadlineCandidateInput.omit({ workCalendar: true });
const CalendarFixture = WorkItemDeadlineCandidateInput.shape.workCalendar.unwrap();

export function isExactWorkItemDeadlineCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "work-item-management" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** Project-visible fixture content supplies test facts only. It grants no
 * membership, calendar authority, human decision, or right to apply changes. */
export async function prepareWorkItemDeadlineTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const request = Request.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const scope = await resolveSyntheticTrialActor(projectPolicy, actor);
    if (!scope) return null;

    const read = async (ref: z.infer<typeof sourceRef>) => {
      const { metadata, bytes } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144) throw new Error("invalid fixture source");
      const rawSha256 = computeContentHash(bytes);
      if (versionContentHash([rawSha256]) !== metadata.contentHash) throw new Error("fixture bytes changed");
      return {
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
        receipt: { artifactId: metadata.artifactId, versionId: metadata.versionId, versionSha256: metadata.contentHash, rawSha256 },
      };
    };

    const proposal = await read(request.data.proposalFixture);
    const fixture = ProposalFixture.parse(proposal.raw);
    if (fixture.projectId !== scope.projectId || fixture.existingItems.some(item => item.projectId !== scope.projectId)) return null;

    const calendar = request.data.calendarFixture ? await read(request.data.calendarFixture) : undefined;
    if (calendar?.receipt.artifactId === proposal.receipt.artifactId) return null;
    const input = WorkItemDeadlineCandidateInput.parse({
      ...fixture,
      ...(calendar ? { workCalendar: CalendarFixture.parse(calendar.raw) } : {}),
    });
    return {
      scope: "synthetic-deadline-review-only" as const,
      input,
      sources: { proposal: proposal.receipt, ...(calendar ? { calendar: calendar.receipt } : {}) },
    };
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareWorkItemDeadlineTrial>>>;
const outputFile = "work-item-deadline-draft.json";

export function workItemDeadlineTrialScript(prepared: Prepared): string {
  const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { propose } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/propose.cjs'));",
    `const {scope, sources, input} = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputFile}'), JSON.stringify({scope, sources, draft: propose(input)}));`,
    "console.log('Synthetic deadline proposal draft saved for review.');",
    "```",
  ].join("\n");
}

function parseWorkItemDeadlineDraft(
  prepared: Prepared,
  files: readonly { name: string; contentBase64: string }[],
) {
  if (files.length !== 1 || files[0]?.name !== outputFile) return null;
  try {
    const result = z.object({
      scope: z.literal("synthetic-deadline-review-only"), sources: z.unknown(), draft: WorkItemDeadlineCandidateOutput,
    }).strict().parse(JSON.parse(Buffer.from(files[0].contentBase64, "base64").toString("utf8")));
    if (JSON.stringify(result.sources) !== JSON.stringify(prepared.sources) ||
        result.draft.projectId !== prepared.input.projectId) return null;
    const candidates = new Map(prepared.input.candidates.map(candidate => [candidate.candidateId, candidate]));
    const { proposals, needsTitle, needsOwner, deadlineQuestions } = result.draft;
    const ids = [...needsTitle, ...needsOwner.map(item => item.candidateId), ...proposals.map(item => item.candidateId)];
    if (candidates.size !== prepared.input.candidates.length || ids.length !== candidates.size ||
        new Set(ids).size !== ids.length || ids.some(id => !candidates.has(id))) return null;
    const members = new Set(prepared.input.declaredMemberIds);
    const openTasks = new Set(prepared.input.existingItems.filter(item => item.status !== "done").map(item => item.taskId));
    const creates = new Map(proposals.flatMap(item => item.kind === "draft-create" ? [[item.candidateId, item] as const] : []));
    if (new Set(deadlineQuestions.map(item => item.candidateId)).size !== deadlineQuestions.length ||
        deadlineQuestions.some(item => {
          const proposal = creates.get(item.candidateId);
          return proposal?.dueDerivation.kind !== "unresolvable" || item.stated !== proposal.dueDerivation.stated;
        }) || [...creates.values()].filter(item => item.dueDerivation.kind === "unresolvable").length !== deadlineQuestions.length) {
      return null;
    }
    const valid = proposals.every(proposal => {
      const candidate = candidates.get(proposal.candidateId);
      if (!candidate || JSON.stringify(candidate.sourceRefs) !== JSON.stringify(proposal.sourceRefs)) return false;
      if (proposal.kind !== "draft-create") return openTasks.has(proposal.taskId);
      const { kind, calendar, stated } = proposal.dueDerivation;
      if (kind === "none" ? stated !== null : stated === null) return false;
      if (kind === "absolute" || kind === "relative-resolved") {
        if (!proposal.dueAt || !proposal.dueAt.endsWith("T23:59:59+08:00") ||
            prepared.input.timeZone !== "Asia/Shanghai" || prepared.input.locale !== "zh-CN") return false;
      } else if (proposal.dueAt !== null) return false;
      if (calendar !== undefined && (kind !== "relative-resolved" || calendar !== prepared.input.workCalendar?.ref ||
          !prepared.input.workCalendar?.entries.some(entry => entry.date === proposal.dueAt?.slice(0, 10) && entry.working))) {
        return false;
      }
      if (kind === "relative-resolved" && stated?.trim().endsWith("个工作日内") && calendar === undefined) return false;
      return candidate.ownerHint?.side !== "them" && candidate.ownerHint?.principalId === proposal.ownerUserId &&
        members.has(proposal.ownerUserId) && !proposal.ownerUserId.startsWith("agent:") &&
        proposal.title === candidate.title.trim().replace(/\s+/gu, " ") &&
        proposal.dueDerivation.stated === candidate.dueAsStated &&
        proposal.possibleDuplicateOf.every(id => openTasks.has(id));
    });
    return valid ? result : null;
  } catch {
    return null;
  }
}

export function matchesWorkItemDeadlineDraft(
  prepared: Prepared, files: readonly { name: string; contentBase64: string }[],
): boolean {
  return parseWorkItemDeadlineDraft(prepared, files) !== null;
}

export async function readSavedWorkItemDeadlineDraft(
  deps: { policy: SyntheticTrialProject | undefined; reader: CurrentProjectSourceBytes; objects: Pick<ObjectStore, "get"> },
  actor: { orgId: OrgId; userId: string },
  row: TrialRunRow,
  pinned: PinnedSkillContent,
) {
  return readSourceBoundTrialDraft({
    objects: deps.objects, actorId: actor.userId, row, pinned,
    expectedName: outputFile, isExactPackage: isExactWorkItemDeadlineCandidate,
    prepareCurrentInput: () => prepareWorkItemDeadlineTrial(deps.policy, deps.reader, actor, row.sampleInput),
    validate: parseWorkItemDeadlineDraft,
  });
}

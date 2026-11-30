import { WorkItemDeadlineCandidateInput } from "@repo/contracts/work-item-proposals-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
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

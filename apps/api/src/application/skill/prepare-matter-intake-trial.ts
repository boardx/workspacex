import { MatterIntakeCandidateInput } from "@repo/contracts/matter-intake-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "b0a38eb78c00bf463759be5c76190ceeaf47974e1d60bd6cdffa27294b6a834f";
const ref = MatterIntakeCandidateInput.shape.request.shape.requestSource.extend({
  artifactId: z.string().min(1).max(80),
});
const trialRequest = MatterIntakeCandidateInput.omit({ request: true, checklist: true }).extend({
  compatibility: z.literal("S114-project-matter-intake-v1"),
  request: ref,
  checklist: ref,
});
const synthetic = { syntheticOnly: z.literal(true) };
const material = MatterIntakeCandidateInput.shape.request.shape.materials.element;
const intakeFile = MatterIntakeCandidateInput.shape.request.omit({ requestSource: true }).extend({
  ...synthetic,
  kind: z.literal("matter-request"),
  scope: MatterIntakeCandidateInput.shape.scope.omit({ projectId: true }),
  materials: z.array(material.extend({ source: ref })).max(30),
});
const checklistFile = MatterIntakeCandidateInput.shape.checklist.omit({ source: true }).extend({
  ...synthetic, kind: z.literal("matter-checklist"),
});
const materialFile = z.object({
  ...synthetic,
  kind: z.literal("matter-material"),
  type: material.shape.type,
  anchors: z.array(material.shape.anchor).min(1).max(30),
}).strict();
const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactMatterIntakeCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "matter-intake" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies a project already scoped to its isolated synthetic context. */
export async function prepareSyntheticMatterIntakeTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof MatterIntakeCandidateInput> | null> {
  try {
    const parsed = trialRequest.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.request.artifactId === parsed.checklist.artifactId ||
        parsed.request.versionId === parsed.checklist.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S114_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [intakeData, checklistData] = await Promise.all([read(parsed.request), read(parsed.checklist)]);
    const intake = intakeFile.parse(intakeData);
    const checklist = checklistFile.parse(checklistData);
    if (intake.scope.intakeKey !== parsed.scope.intakeKey || intake.scope.jurisdiction !== parsed.scope.jurisdiction ||
        intake.scope.asOf !== parsed.scope.asOf) return null;
    const boundMaterials = await Promise.all(intake.materials.map(async item => {
      const doc = materialFile.parse(await read(item.source));
      if (doc.type !== item.type || !doc.anchors.includes(item.anchor)) throw new Error("S114_MATERIAL_ANCHOR_UNAVAILABLE");
      return { type: item.type, source: coordinate(item.source), anchor: item.anchor };
    }));
    return MatterIntakeCandidateInput.parse({
      syntheticOnly: true,
      intent: parsed.intent,
      scope: parsed.scope,
      request: {
        requestSource: coordinate(parsed.request), lane: intake.lane, requestedReviewBy: intake.requestedReviewBy, materials: boundMaterials,
      },
      checklist: { source: coordinate(parsed.checklist), jurisdiction: checklist.jurisdiction, lanes: checklist.lanes },
    });
  } catch {
    return null;
  }
}

export async function prepareMatterIntakeTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticMatterIntakeTrial(sources, trusted, sampleInput) : null;
}

export function matterIntakeTrialScript(input: z.infer<typeof MatterIntakeCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { prepareIntake } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/intake.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'matter-intake-draft.json'), JSON.stringify(prepareIntake(input)));",
    "console.log('Matter intake draft saved for human review.');",
    "```",
  ].join("\n");
}

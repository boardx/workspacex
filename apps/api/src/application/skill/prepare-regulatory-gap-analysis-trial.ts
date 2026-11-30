import { RegulatoryGapAnalysisCandidateInput } from "@repo/contracts/regulatory-gap-analysis-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "32ef0f4d93ea63d3756298cee6e127b29fef60f58977c374329599a28001b990";
const ref = RegulatoryGapAnalysisCandidateInput.shape.checklist.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const trialRequest = RegulatoryGapAnalysisCandidateInput.omit({ checklist: true, controlRegister: true }).extend({
  compatibility: z.literal("S109-project-control-gap-v1"),
  checklist: ref,
  controlRegister: ref,
});
const syntheticOnly = z.literal(true);
const checklistFile = RegulatoryGapAnalysisCandidateInput.shape.checklist.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("regulatory-gap-checklist"),
});
const observation = RegulatoryGapAnalysisCandidateInput.shape.controlRegister.shape.observations.element;
const entry = observation.pick({ controlId: true, anchor: true }).extend({ source: ref });
const registerFile = z.object({
  syntheticOnly, kind: z.literal("control-register"),
  checklist: ref,
  asOf: RegulatoryGapAnalysisCandidateInput.shape.scope.shape.asOf,
  entries: z.array(entry).max(60),
}).strict();
const observationFile = observation.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("control-observation"),
});
const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactRegulatoryGapAnalysisCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "regulatory-gap-analysis" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticRegulatoryGapAnalysisTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof RegulatoryGapAnalysisCandidateInput> | null> {
  try {
    const parsed = trialRequest.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.checklist.artifactId === parsed.controlRegister.artifactId ||
        parsed.checklist.versionId === parsed.controlRegister.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S109_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [checklistData, registerData] = await Promise.all([read(parsed.checklist), read(parsed.controlRegister)]);
    const checklist = checklistFile.parse(checklistData);
    const register = registerFile.parse(registerData);
    if (register.asOf !== parsed.scope.asOf || register.checklist.artifactId !== parsed.checklist.artifactId ||
        register.checklist.versionId !== parsed.checklist.versionId || register.checklist.sha256 !== parsed.checklist.sha256) return null;

    const observations: z.infer<typeof observation>[] = [];
    const controls = new Set(checklist.requirements.map(item => item.controlId));
    const seenVersions = new Set<string>();
    for (const item of register.entries) {
      if (!controls.has(item.controlId) || seenVersions.has(item.source.versionId)) return null;
      seenVersions.add(item.source.versionId);
      const { syntheticOnly: _synthetic, kind: _kind, ...fields } = observationFile.parse(await read(item.source));
      if (fields.controlId !== item.controlId || fields.anchor !== item.anchor) return null;
      observations.push({ ...fields, source: coordinate(item.source) });
    }
    return RegulatoryGapAnalysisCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      checklist: { source: coordinate(parsed.checklist), jurisdiction: checklist.jurisdiction, requirements: checklist.requirements },
      controlRegister: { source: coordinate(parsed.controlRegister), observations },
    });
  } catch {
    return null;
  }
}

export async function prepareRegulatoryGapAnalysisTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticRegulatoryGapAnalysisTrial(sources, trusted, sampleInput) : null;
}

export function regulatoryGapAnalysisTrialScript(input: z.infer<typeof RegulatoryGapAnalysisCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { compare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'regulatory-control-gap.json'), JSON.stringify(compare(input)));",
    "console.log('Control gap evidence saved for human review.');",
    "```",
  ].join("\n");
}

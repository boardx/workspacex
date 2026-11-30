import { LegalResearchCandidateInput } from "@repo/contracts/legal-research-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "c3a1dcd2d939ce97714ce383835d4dabda5e7f15bb8c5ee8be46aa28d94b8eb7";
const ref = LegalResearchCandidateInput.shape.corpus.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const trialRequest = LegalResearchCandidateInput.omit({ researchPlan: true, corpus: true }).extend({
  compatibility: z.literal("S107-project-closed-corpus-v1"), researchPlan: ref, corpus: ref,
});
const fixtureScope = {
  syntheticOnly: z.literal(true),
  useScope: z.literal("closed-synthetic-research"),
  license: z.enum(["CC0-1.0", "Apache-2.0"]),
};
const planFile = LegalResearchCandidateInput.shape.researchPlan.omit({ source: true }).extend({
  ...fixtureScope,
  sourceType: z.literal("research-plan"),
  asOf: LegalResearchCandidateInput.shape.scope.shape.asOf,
});
const record = LegalResearchCandidateInput.shape.corpus.shape.records.element;
const indexEntry = z.object({ source: ref, issueId: record.shape.issueId, blockId: record.shape.anchor.shape.blockId }).strict();
const corpusFile = z.object({
  ...fixtureScope,
  sourceType: z.literal("research-corpus"),
  researchPlan: ref,
  entries: z.array(indexEntry).max(60),
}).strict();
const recordFile = record.omit({ source: true }).extend({ ...fixtureScope, sourceType: z.literal("research-record") });

const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactLegalResearchCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "legal-research" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The authorized caller supplies an already scoped isolated synthetic project. */
export async function prepareSyntheticLegalResearchTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof LegalResearchCandidateInput> | null> {
  try {
    const parsed = trialRequest.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.researchPlan.artifactId === parsed.corpus.artifactId ||
        parsed.researchPlan.versionId === parsed.corpus.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S107_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [planData, corpusData] = await Promise.all([read(parsed.researchPlan), read(parsed.corpus)]);
    const plan = planFile.parse(planData);
    const corpus = corpusFile.parse(corpusData);
    const planRef = parsed.researchPlan;
    if (plan.asOf !== parsed.scope.asOf || corpus.researchPlan.artifactId !== planRef.artifactId ||
        corpus.researchPlan.versionId !== planRef.versionId || corpus.researchPlan.sha256 !== planRef.sha256) return null;

    const records: z.infer<typeof record>[] = [];
    const plannedIssues = new Set(plan.issues.map(item => item.issueId));
    const seenVersions = new Set<string>();
    for (const entry of corpus.entries) {
      if (!plannedIssues.has(entry.issueId) || seenVersions.has(entry.source.versionId)) return null;
      seenVersions.add(entry.source.versionId);
      const { license: _license, useScope: _scope, syntheticOnly: _synthetic, sourceType: _type, ...fields } =
        recordFile.parse(await read(entry.source));
      if (fields.issueId !== entry.issueId || fields.anchor.blockId !== entry.blockId) return null;
      records.push({ ...fields, source: coordinate(entry.source) });
    }
    return LegalResearchCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      researchPlan: { source: coordinate(planRef), jurisdiction: plan.jurisdiction, issues: plan.issues },
      corpus: { source: coordinate(parsed.corpus), records },
    });
  } catch {
    return null;
  }
}

export async function prepareLegalResearchTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticLegalResearchTrial(sources, trusted, sampleInput) : null;
}

export function legalResearchTrialScript(input: z.infer<typeof LegalResearchCandidateInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { checkCoverage } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'legal-research-evidence.json'), JSON.stringify(checkCoverage(input)));",
    "console.log('Closed-corpus evidence saved for human review.');",
    "```",
  ].join("\n");
}

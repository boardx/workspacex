import { isDeepStrictEqual } from "node:util";
import { AccountHealthCandidateInput, AccountHealthCandidateOutput } from "@repo/contracts/account-health-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "07c902f5d9e77da0ac82abd608160c567adf7e98b51c94ddc25c253e66c1d19e";
const { syntheticOnly, accountId, engagement, milestones, support } = AccountHealthCandidateInput.shape;
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/);
const anchor = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,18}$/);
const request = z.object({
  syntheticOnly, compatibility: z.literal("S035-project-account-health-v1"), projectId: id, accountId,
  artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const snapshot = z.object({
  syntheticOnly, kind: z.literal("account-health-aggregate-snapshot"), projectId: id, accountId,
  engagement: engagement.unwrap().omit({ accountId: true, sourceRef: true }).extend({ anchor }).nullable(),
  milestones: milestones.unwrap().omit({ accountId: true, sourceRef: true }).extend({ anchor }).nullable(),
  support: support.unwrap().omit({ accountId: true, sourceRef: true }).extend({ anchor }).nullable(),
}).strict();

export function isExactAccountHealthCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "customer-health" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareAccountHealthTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(policy, actor);
  if (!trusted) return null;
  try {
    const ref = request.parse(JSON.parse(sampleInput));
    if (ref.projectId !== trusted.projectId) return null;
    const { bytes, metadata } = await sources.readCurrentBytes(trusted.orgId, trusted.userId, trusted.projectId, {
      versionId: ref.versionId, expectedSha256: ref.sha256,
    });
    if (metadata.artifactId !== ref.artifactId || metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== ref.sha256) return null;

    const source = snapshot.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (source.projectId !== trusted.projectId || source.accountId !== ref.accountId ||
        (source.milestones && source.milestones.overdue > source.milestones.assessed)) return null;

    const bind = <T extends { readonly anchor: string }>(item: T | null) => {
      if (item === null) return null;
      const { anchor, ...fields } = item;
      return { ...fields, accountId: source.accountId, sourceRef: `${ref.versionId}#${anchor}` };
    };
    return AccountHealthCandidateInput.parse({
      syntheticOnly: true, accountId: source.accountId,
      engagement: bind(source.engagement), milestones: bind(source.milestones), support: bind(source.support),
    });
  } catch {
    return null;
  }
}

type TrialInput = z.infer<typeof AccountHealthCandidateInput>;
type Dimension = z.infer<typeof AccountHealthCandidateOutput>["dimensions"][number];

export function accountHealthTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { reviewAccountHealth } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'account-health-draft.json'), JSON.stringify(reviewAccountHealth(input)));",
    "console.log('Synthetic account health draft saved for review.');",
    "```",
  ].join("\n");
}

export function matchesAccountHealthDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "account-health-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const output = AccountHealthCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { accountId, support, milestones, engagement } = input;
    if (output.accountId !== accountId ||
        [support, milestones, engagement].some(item => item !== null && item.accountId !== accountId) ||
        (milestones && milestones.overdue > milestones.assessed)) return false;

    const supportColor = !support ? "not-visible"
      : support.openPriorityOne > 0 || support.openEscalations > 0 ? "red"
        : support.openPastSla > 0 ? "amber" : "green";
    const valueColor = !milestones || !milestones.assessed ? "not-visible"
      : milestones.overdue * 2 >= milestones.assessed ? "red"
        : milestones.overdue > 0 ? "amber" : "green";
    const lowBase = engagement !== null && engagement.comparison < 3;
    const change = engagement ? (engagement.current - engagement.comparison) * 100 : 0;
    const baseline = engagement ? Math.max(engagement.comparison, 1) : 1;
    const engagementColor = !engagement ? "not-visible" : change <= -40 * baseline ? "red"
      : change <= -15 * baseline || lowBase ? "amber" : "green";
    const dimensions: Dimension[] = [
      { dimension: "support", color: supportColor, sourceRef: support?.sourceRef ?? null, lowBase: false },
      { dimension: "value", color: valueColor, sourceRef: milestones?.sourceRef ?? null, lowBase: false },
      { dimension: "engagement", color: engagementColor, sourceRef: engagement?.sourceRef ?? null, lowBase },
    ];
    const evidenceThin = dimensions.some(item => item.color === "not-visible");
    const reds = dimensions.filter(item => item.color === "red");
    const ambers = dimensions.filter(item => item.color === "amber");
    const overall = reds.length ? "red" : evidenceThin ? "insufficient-evidence" : ambers.length ? "amber" : "green";
    const drivers = (overall === "red" ? reds : overall === "amber" ? ambers : []).slice(0, 2).map(item => item.dimension);
    return output.summary === "Review visible account health dimensions and unresolved coverage." &&
      output.overall === overall && output.evidenceThin === evidenceThin &&
      isDeepStrictEqual(output.dimensions, dimensions) && isDeepStrictEqual(output.drivers, drivers);
  } catch {
    return false;
  }
}

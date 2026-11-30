import { isDeepStrictEqual } from "node:util";
import { DataProfileCandidateInput, DataProfileCandidateOutput } from "@repo/contracts/data-profile-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { readSourceBoundTrialDraft } from "./read-source-bound-trial-draft";
import type { TrialRunRow } from "./trial-run-async-ports";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const requestSchema = z.object({
  compatibility: z.literal("S157-project-profile-v1"),
  versionId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const fixtureSchema = DataProfileCandidateInput.omit({ source: true });
const candidateDigest = "15c53f49438b3eaa9ed4fe8f1ea42ca9bf931fa01657f0fba216450077668cc1";

export function requestsDataProfileTrial(sampleInput: string): boolean {
  try { return JSON.parse(sampleInput)?.compatibility === "S157-project-profile-v1"; } catch { return false; }
}

export function isExactDataProfileCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "data-exploration" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareDataProfileTrial(
  policy: SyntheticTrialProject | undefined,
  reader: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  request: unknown,
) {
  try {
    const parsed = requestSchema.safeParse(typeof request === "string" ? JSON.parse(request) : request);
    if (!parsed.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;
    const { versionId, sha256 } = parsed.data;
    const { metadata, bytes } = await reader.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId, expectedSha256: sha256,
    });
    if (metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== sha256) return null;
    const fixture = fixtureSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return DataProfileCandidateInput.parse({
      ...fixture, source: { datasetId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
    });
  } catch {
    return null;
  }
}

type Profile = NonNullable<Awaited<ReturnType<typeof prepareDataProfileTrial>>>;
export const DATA_PROFILE_DRAFT_FILE = "data-profile-draft.json";
const minimumCell = 10;
const discloseCount = (value: number) => value > 0 && value < minimumCell ? null : value;

/** Check the immutable worker's aggregate claims against the authorized numeric snapshot. */
function matchesProfileEvidence(input: Profile, draft: z.infer<typeof DataProfileCandidateOutput>): boolean {
  const keys = input.grainKeys.filter(value => value !== null);
  const duplicates = keys.length - new Set(keys).size;
  const reason = duplicates ? "duplicate-observed" : keys.length !== input.rowCount ? "missing-key"
    : input.basis === "sample" ? "sample-only" : "full-no-repeats";
  const grainStatus = duplicates ? "refuted" : reason === "full-no-repeats" ? "verified" : "unverified";
  if (input.grainKeys.length !== input.rowCount || draft.grain.reason !== reason ||
      draft.grain.status !== grainStatus || draft.grain.duplicateRowCount !== discloseCount(duplicates)) return false;

  const quantiles = { p1: 1, p5: 5, p25: 25, p50: 50, p75: 75, p95: 95, p99: 99 } as const;
  return draft.columns.every((column, index) => {
    const metric = input.metrics[index];
    if (!metric || metric.values.length !== input.rowCount ||
        column.basis !== input.basis || column.name !== metric.name) return false;
    const values = metric.values.filter(value => value !== null);
    if (values.length < minimumCell) return column.status === "suppressed-small-cell" && column.numeric === null;
    const observed = column.numeric;
    if (column.status !== "profiled" || !observed ||
        observed.missingCount !== discloseCount(input.rowCount - values.length) ||
        observed.zeroCount !== discloseCount(values.filter(value => value === 0).length) ||
        observed.negativeCount !== discloseCount(values.filter(value => value < 0).length)) return false;
    values.sort((left, right) => left - right);
    return (Object.keys(quantiles) as Array<keyof typeof quantiles>).every(field =>
      observed[field] === values[Math.ceil(values.length * quantiles[field] / 100) - 1]);
  });
}

export function dataProfileTrialScript(input: Profile) {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "const fs = require('node:fs'), path = require('node:path');",
    "const {profileSyntheticData} = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${DATA_PROFILE_DRAFT_FILE}'), JSON.stringify(profileSyntheticData(input)));`,
  ].join("\n");
}

export function readDataProfileDraft(input: Profile, files: readonly { name: string; contentBase64: string }[]) {
  if (files.length !== 1 || files[0]?.name !== DATA_PROFILE_DRAFT_FILE) return null;
  try {
    const bytes = Buffer.from(files[0].contentBase64, "base64");
    if (bytes.byteLength > 262_144) return null;
    const draft = DataProfileCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (!isDeepStrictEqual(draft.source, input.source) || draft.basis !== input.basis || draft.rowCount !== input.rowCount ||
        draft.columns.length !== input.metrics.length || !matchesProfileEvidence(input, draft)) return null;
    return draft;
  } catch {
    return null;
  }
}

export async function readSavedDataProfileDraft(
  deps: { policy: SyntheticTrialProject | undefined; reader: CurrentProjectSourceBytes; objects: Pick<ObjectStore, "get"> },
  actor: { orgId: OrgId; userId: string },
  row: TrialRunRow,
  pinned: PinnedSkillContent,
) {
  return readSourceBoundTrialDraft({
    objects: deps.objects, actorId: actor.userId, row, pinned,
    expectedName: DATA_PROFILE_DRAFT_FILE, isExactPackage: isExactDataProfileCandidate,
    prepareCurrentInput: () => prepareDataProfileTrial(deps.policy, deps.reader, actor, row.sampleInput),
    validate: readDataProfileDraft,
  });
}

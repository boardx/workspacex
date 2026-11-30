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
        draft.columns.length !== input.metrics.length ||
        draft.columns.some((column, index) => column.basis !== input.basis || column.name !== input.metrics[index]?.name) ||
        (input.basis === "sample" && draft.grain.status === "verified")) return null;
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

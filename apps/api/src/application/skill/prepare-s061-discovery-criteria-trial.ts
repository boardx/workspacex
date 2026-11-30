import { createHash } from "node:crypto";
import { z } from "zod";
import { DiscoveryCriteriaCandidateOutput } from "@repo/contracts/discovery-criteria-candidate";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { prepareS061DiscoveryCriteriaSource } from "../work-content/prepare-s061-discovery-criteria-source";

const exactDigest = "30873dc4089d45fa601c19b1b6055124a9a35a523a3b994ea8dc7df8b241da47";
const compatibility = "S061-project-discovery-criteria-v1";
const sourceRequest = z.object({
  compatibility: z.literal(compatibility),
  source: z.unknown(),
}).strict();
const outputName = "discovery-criteria-source-draft.json";
type Context = Parameters<typeof prepareS061DiscoveryCriteriaSource>[1];

interface Deps {
  readonly sources: Parameters<typeof prepareS061DiscoveryCriteriaSource>[0];
  /** Host-only boundary. Supply the existing trial authorization for this caller, project and installed version. */
  authorizeTrial(context: Context & { readonly versionId: string }): Promise<boolean>;
}

export function isExactS061DiscoveryCriteriaCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "product-discovery" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === exactDigest;
}

/** Internal-only preparation. Actual execution remains the responsibility of the authorized trial runner. */
export async function prepareS061DiscoveryCriteriaTrial(
  deps: Deps,
  context: Context,
  skill: PinnedSkillContent,
  reference: unknown,
) {
  try {
    if (!isExactS061DiscoveryCriteriaCandidate(skill) || !await deps.authorizeTrial({ ...context, versionId: skill.versionId })) return null;

    const prepared = await prepareS061DiscoveryCriteriaSource(deps.sources, context, reference);
    if (prepared.status !== "ready") return null;

    const serialized = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/freeze.cjs'));",
      `const input = JSON.parse(Buffer.from('${serialized}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(method.freeze(input)));`,
      "```",
    ].join("\n");
    return { versionId: skill.versionId, input: prepared.input, origin: prepared.origin, outputName, script };
  } catch {
    return null;
  }
}


/** Explicit opt-in keeps the preexisting inline synthetic trial on its normal path. */
export function isS061SourceTrial(skill: PinnedSkillContent, sampleInput: string): boolean {
  if (skill.stableName !== "product-discovery") return false;
  try {
    return JSON.parse(sampleInput)?.compatibility === compatibility;
  } catch {
    return false;
  }
}

/** Resolve project binding from the host-only fixture policy, never from the sample. */
export async function prepareBoundS061Trial(
  policy: SyntheticTrialProject | undefined,
  sources: Deps["sources"],
  actor: Pick<Context, "orgId" | "userId">,
  skill: PinnedSkillContent,
  sampleInput: string,
) {
  try {
    const request = sourceRequest.safeParse(JSON.parse(sampleInput));
    if (!request.success || request.data.source === undefined) return null;
    const context = await resolveSyntheticTrialActor(policy, actor);
    if (!context) return null;
    return await prepareS061DiscoveryCriteriaTrial({
      sources,
      authorizeTrial: async checked => checked.orgId === context.orgId && checked.userId === context.userId &&
        checked.projectId === context.projectId && checked.versionId === skill.versionId,
    }, context, skill, request.data.source);
  } catch {
    return null;
  }
}

function withoutLabel<T extends { label?: string | undefined }>({ label: _label, ...criterion }: T) {
  return criterion;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, nested]) => [key, canonical(nested)]));
}

export function isS061TrialDraft(
  files: readonly { name: string; contentBase64: string }[],
  input: NonNullable<Awaited<ReturnType<typeof prepareBoundS061Trial>>>["input"],
): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== outputName) return false;
  try {
    const payload = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    const parsed = DiscoveryCriteriaCandidateOutput.safeParse(JSON.parse(payload));
    if (!parsed.success) return false;
    const draft = parsed.data;
    const expected = input.tests.map(({ assumptionId, targetRung, pass, fail, minSample }) => ({
      assumptionId, targetRung, pass: DiscoveryCriteriaCandidateOutput.shape.tests.element.shape.pass.parse(withoutLabel(pass)),
      fail: DiscoveryCriteriaCandidateOutput.shape.tests.element.shape.fail.parse(withoutLabel(fail)), minSample,
    }));
    if (JSON.stringify(draft.tests) !== JSON.stringify(expected)) return false;
    return draft.criteriaDigest === createHash("sha256").update(JSON.stringify(canonical(expected))).digest("hex");
  } catch {
    return false;
  }
}

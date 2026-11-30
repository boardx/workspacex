import { createHash } from "node:crypto";
import { z } from "zod";
import { KpiDesignCandidateOutput } from "@repo/contracts/kpi-design-candidate";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { prepareS162KpiDesignSource } from "../work-content/prepare-s162-kpi-design-source";

const exactDigest = "2fbe455f564ce94b94eed7d572d7917f62d9f6e78d0d8417d98cbc152b5cab70";
const compatibility = "S162-project-kpi-design-v1";
const sourceRequest = z.object({
  compatibility: z.literal(compatibility),
  source: z.unknown(),
}).strict();
const outputName = "kpi-design-source-draft.json";
type Context = Parameters<typeof prepareS162KpiDesignSource>[1];

interface Deps {
  readonly sources: Parameters<typeof prepareS162KpiDesignSource>[0];
  /** Host-only boundary. Supply the existing trial authorization for this caller, project and installed version. */
  authorizeTrial(context: Context & { readonly versionId: string }): Promise<boolean>;
}

export function isExactS162KpiDesignCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "kpi-design" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === exactDigest;
}

/** Internal-only preparation. Actual execution remains the responsibility of the authorized trial runner. */
export async function prepareS162KpiDesignTrial(
  deps: Deps,
  context: Context,
  skill: PinnedSkillContent,
  reference: unknown,
) {
  try {
    if (!isExactS162KpiDesignCandidate(skill) || !await deps.authorizeTrial({ ...context, versionId: skill.versionId })) return null;

    const prepared = await prepareS162KpiDesignSource(deps.sources, context, reference);
    if (prepared.status !== "ready") return null;

    const serialized = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/design.cjs'));",
      `const input = JSON.parse(Buffer.from('${serialized}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(method.design(input)));`,
      "```",
    ].join("\n");
    return { versionId: skill.versionId, input: prepared.input, origin: prepared.origin, outputName, script };
  } catch {
    return null;
  }
}


/** Explicit opt-in keeps the preexisting internal inline KPI composition on its normal path. */
export function isS162SourceTrial(skill: PinnedSkillContent, sampleInput: string): boolean {
  if (skill.stableName !== "kpi-design") return false;
  try {
    return JSON.parse(sampleInput)?.compatibility === compatibility;
  } catch {
    return false;
  }
}

/** Resolve project binding from the host-only fixture policy, never from the sample. */
export async function prepareBoundS162Trial(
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
    return await prepareS162KpiDesignTrial({
      sources,
      authorizeTrial: async checked => checked.orgId === context.orgId && checked.userId === context.userId &&
        checked.projectId === context.projectId && checked.versionId === skill.versionId,
    }, context, skill, request.data.source);
  } catch {
    return null;
  }
}

export function isS162TrialDraft(
  files: readonly { name: string; contentBase64: string }[],
  input: NonNullable<Awaited<ReturnType<typeof prepareBoundS162Trial>>>["input"],
): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== outputName) return false;
  try {
    const payload = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    const parsed = KpiDesignCandidateOutput.safeParse(JSON.parse(payload));
    if (!parsed.success) return false;
    const draft = parsed.data;
    const nodes = [input.parent, ...input.children];
    const childIds = input.children.map(node => node.kpiId);
    const checkId = "sum-" + createHash("sha256").update(JSON.stringify([input.parent.kpiId, childIds])).digest("hex");
    const check = draft.decompositionChecks[0];
    return draft.objective === input.objective && draft.reviewCadence === input.reviewCadence &&
      JSON.stringify(draft.nodes) === JSON.stringify(nodes) &&
      check?.checkId === checkId && check.parent === input.parent.kpiId && check.tolerance === input.tolerance &&
      JSON.stringify(check.children) === JSON.stringify(childIds) &&
      JSON.stringify(draft.definitionRequests.map(({ kpiId, intent, grain }) => ({ kpiId, intent, grain }))) ===
        JSON.stringify(nodes.map(({ kpiId, intent, grain }) => ({ kpiId, intent, grain })));
  } catch {
    return false;
  }
}

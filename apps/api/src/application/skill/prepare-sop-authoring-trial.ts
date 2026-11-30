import { SopCompileInput, SopCompileOutput, type SopSourceRef } from "@repo/contracts/sop-authoring-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const request = z.object({
  compatibility: z.literal("S019-project-structured-sop-v1"),
  source: z.object({
    versionId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }).strict(),
  audience: SopCompileInput.shape.audience,
}).strict();

const material = SopCompileInput.shape.materials.element;
const sourceFixture = z.object({
  kind: z.literal("synthetic-sop-structured-source-v1"),
  process: material.omit({ ref: true }).extend({
    steps: material.shape.steps.element.omit({ evidence: true, changeOrigin: true }).array().min(1).max(100),
    exceptions: material.shape.exceptions.element.omit({ evidence: true }).array().max(100),
    metrics: material.shape.metrics.element.omit({ kpiRef: true }).array().max(30),
  }),
}).strict();

export function isExactSopAuthoringCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "sop-authoring" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "0d4572517463bed0abd9a0446fb2b4e09b21930545f7a1327e74965d8274b11f";
}

/** Existing structured supplied-material trials keep their current dispatch. */
export function isSuppliedSopAuthoringTrialInput(sampleInput: string): boolean {
  try {
    return SopCompileInput.safeParse(JSON.parse(sampleInput)).success;
  } catch {
    return false;
  }
}

/** The exact current project upload supplies process facts, not authority to approve or publish. */
export async function prepareSopAuthoringTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const parsed = request.safeParse(JSON.parse(sampleInput));
    if (!parsed.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;

    const { source, audience } = parsed.data;
    const { metadata, bytes } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;

    const { process } = sourceFixture.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const ref: z.infer<typeof SopSourceRef> = { kind: "artifact", id: metadata.artifactId, version: metadata.versionId };
    const input = SopCompileInput.parse({
      syntheticOnly: true, mode: "new", processName: process.processName, sources: [ref], audience,
      materials: [{
        ...process, ref,
        steps: process.steps.map(step => ({ ...step, evidence: [ref] })),
        exceptions: process.exceptions.map(exception => ({ ...exception, evidence: [ref] })),
      }],
    });
    return { input, source: { ...ref, sha256: source.sha256 } };
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareSopAuthoringTrial>>>;
const draftFile = "sop-source-draft.json";

export function sopAuthoringTrialScript(prepared: Prepared): string {
  const payload = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { compile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/compile.cjs'));",
    `const { source, input } = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftFile}'), JSON.stringify({ source, draft: compile(input) }));`,
    "console.log('Unsigned SOP draft saved for review.');",
    "```",
  ].join("\n");
}

export function matchesSopAuthoringDraft(
  prepared: Prepared,
  files: readonly { name: string; contentBase64: string }[],
): boolean {
  if (files.length !== 1 || files[0]?.name !== draftFile) return false;
  try {
    const result = z.object({ source: z.unknown(), draft: SopCompileOutput }).strict()
      .parse(JSON.parse(Buffer.from(files[0].contentBase64, "base64").toString("utf8")));
    const material = prepared.input.materials[0];
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    return !!material && same(result.source, prepared.source) &&
      result.draft.processName === material.processName && same(result.draft.provenance, prepared.input.sources) &&
      same(result.draft.steps, material.steps) && same(result.draft.exceptions, material.exceptions) &&
      same(result.draft.metrics, material.metrics) && result.draft.removedSteps.length === 0 &&
      result.draft.docControl.supersedes === undefined;
  } catch {
    return false;
  }
}

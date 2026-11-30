import { isDeepStrictEqual } from "node:util";
import { BusinessModelCandidateInput, BusinessModelCandidateOutput } from "@repo/contracts/business-model-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const Request = z.object({
  compatibility: z.literal("S199-project-business-model-v1"),
  source: z.object({ versionId: z.string().min(1).max(120), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
}).strict();

export function isExactBusinessModelCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "business-model-analysis" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "f42030a8935db3ea7126a8bdecf51dfc5d752f918f0fa198f7e829b663c4b6ea";
}

/** Resolve the source from a trusted synthetic project and confirm the current immutable bytes. */
export async function prepareBusinessModelTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  skill: PinnedSkillContent,
  sampleInput: string,
) {
  try {
    if (!isExactBusinessModelCandidate(skill)) return null;
    const request = Request.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;

    const { source } = request.data;
    const { metadata, bytes } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;

    const input = BusinessModelCandidateInput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const sourceRefs = new Set(input.sources.map(item => item.ref));
    if (sourceRefs.size !== input.sources.length ||
        input.statements.some(item => item.sourceRef !== undefined && !sourceRefs.has(item.sourceRef))) return null;

    return { source: { ...source, artifactId: metadata.artifactId }, input };
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareBusinessModelTrial>>>;
const recordSchema = z.object({
  source: Request.shape.source.extend({ artifactId: z.string().min(1) }),
  canvas: BusinessModelCandidateOutput,
}).strict();

/** Verify the exact source receipt and each canvas element before a caller may persist the draft. */
export function verifyBusinessModelTrial(prepared: Prepared, result: unknown): boolean {
  const parsed = recordSchema.safeParse(result);
  if (!parsed.success || !parsed.data.canvas.ok || !isDeepStrictEqual(parsed.data.source, prepared.source)) return false;
  const draft = parsed.data.canvas;
  const { input } = prepared;
  if (!isDeepStrictEqual(draft.subject, input.subject)) return false;

  const used = new Set(input.statements.flatMap(item => item.sourceRef ? [item.sourceRef] : []));
  const unmapped = input.sources.filter(item => !used.has(item.ref)).map(item => item.ref);
  if (!isDeepStrictEqual(draft.unmappedSourceRefs, unmapped)) return false;

  const remainingElements = new Set(BusinessModelCandidateInput.shape.statements.element.shape.element.options);
  for (const row of draft.canvas) {
    if (!remainingElements.delete(row.element)) return false;
    const entries = input.statements.filter(item => item.element === row.element).map(({ element: _element, ...item }) => ({
      ...item, evidenceState: "stated",
    }));
    const expected = entries.length ? entries : [{ evidenceState: "missing", statement: null }];
    if (!isDeepStrictEqual(row.entries, expected)) return false;
  }
  return remainingElements.size === 0;
}

const draftFile = "business-model-canvas-draft.json";

export function targetsBusinessModelTrial(skill: PinnedSkillContent, sampleInput: string): boolean {
  if (isExactBusinessModelCandidate(skill)) return true;
  if (skill.stableName !== "business-model-analysis") return false;
  try {
    return JSON.parse(sampleInput)?.compatibility === Request.shape.compatibility.value;
  } catch {
    return false;
  }
}

export function businessModelTrialScript(prepared: Prepared): string {
  const encoded = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { decompose } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/decompose.cjs'));",
    `const { source, input } = JSON.parse(Buffer.from('${encoded}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftFile}'), JSON.stringify({ source, canvas: decompose(input) }));`,
    "```",
  ].join("\n");
}

export function matchesBusinessModelDraft(prepared: Prepared, files: readonly { name: string; contentBase64: string }[]): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== draftFile) return false;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    return verifyBusinessModelTrial(prepared, JSON.parse(text));
  } catch {
    return false;
  }
}

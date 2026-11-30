import { z } from "zod";
import type { PinnedSkillContent } from "../agent-run/ports";
import { newWorkSkillSchemaValidator } from "../work-eval/machine-schema-validator";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { parseWorkSkillManifest } from "../../domain/skill/work-skill-manifest";
import type { OrgId } from "../../domain/org-id";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const exactDigest = "4d29e1287c6b63e11a73dae4a948585dc8ad6ce1a4af958c8250f603c68f3f31";
const compatibility = "S076-project-handoff-scope-v1";
const id = z.string().min(1).max(160);
const sourceRequest = z.object({
  compatibility: z.literal(compatibility),
  source: z.object({ artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/u) }).strict(),
}).strict();
const outputName = "handoff-scope-source-draft.json";

/** Internal admission helper. Project comes from the host's synthetic trial policy, and the
 * authorized file supplies all mappings. Neither the fixture nor this helper asserts full W030 readiness.
 * The calling trial entry must still authorize the actor and installed version normally.
 */
export async function prepareBoundS076HandoffScopeTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  skill: PinnedSkillContent,
  sampleInput: string,
) {
  try {
    const request = sourceRequest.safeParse(JSON.parse(sampleInput));
    const pkg = skill.package;
    if (!request.success || skill.stableName !== "design-handoff" || !skill.versionId || pkg?.versionId !== skill.versionId) return null;
    const files = pkg.files.map(file => ({ path: file.path, bytes: Buffer.from(file.contentBase64, "base64") }));
    if (workSkillSourceContentDigest(files) !== exactDigest) return null;
    const markdown = files.find(file => file.path === "SKILL.md")?.bytes.toString("utf8");
    if (!markdown) return null;
    const manifest = parseWorkSkillManifest("SKILL.md", markdown);
    if (manifest.kind !== "valid") return null;

    const context = await resolveSyntheticTrialActor(policy, actor);
    if (!context) return null;
    const ref = request.data.source;
    const { metadata, bytes } = await sources.readCurrentBytes(context.orgId, context.userId, context.projectId,
      { versionId: ref.versionId, expectedSha256: ref.sha256 });
    if (metadata.artifactId !== ref.artifactId || metadata.versionId !== ref.versionId ||
        metadata.contentHash !== ref.sha256 || metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 256 * 1024 ||
        versionContentHash([computeContentHash(bytes)]) !== ref.sha256) return null;
    const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!newWorkSkillSchemaValidator().compile(manifest.manifest.inputSchema)(input)) return null;

    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const { trace } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/trace.cjs'));",
      `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(trace(input)));`,
      "```",
    ].join("\n");
    return {
      versionId: skill.versionId,
      script,
      outputName,
      origin: { ...ref, projectId: context.projectId, inputAuthority: "fixture-declared-project-file" as const },
    };
  } catch {
    return null;
  }
}

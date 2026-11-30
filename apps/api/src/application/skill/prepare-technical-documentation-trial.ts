import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { BoundArchitectureDesignOutput } from "@repo/contracts/architecture-design-candidate";
import { BoundTechnicalDocumentationInput, TechnicalDocumentationSourceRequest } from "@repo/contracts/technical-documentation-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { isExactArchitectureDesignSourceCandidate, prepareArchitectureDesignTrial } from "./prepare-architecture-design-trial";
import type { SkillTrialRunStore } from "./trial-run-async-ports";

const candidateDigest = "e7efe39eb457f050477a2c2019af53153de269688748149e0b4b026778981fd2";

export function isExactTechnicalDocumentationSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "technical-documentation" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareTechnicalDocumentationTrial(
  deps: {
    sources: CurrentProjectSourceBytes;
    store: Pick<SkillTrialRunStore, "findForActor">;
    runs: Pick<AgentRunStore, "readPinnedSkills">;
    objects: Pick<ObjectStore, "get">;
  },
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundTechnicalDocumentationInput> | null> {
  try {
    const { projectId, architecture, locale, metadata } = TechnicalDocumentationSourceRequest.parse(JSON.parse(sampleInput));
    const { trialRunId, versionId, sha256 } = architecture;
    const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: trialRunId });
    if (!row || row.id !== trialRunId || row.actorId !== actor.userId || row.status !== "succeeded" ||
        row.versionId !== versionId || row.artifacts.length !== 1) return null;
    const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [versionId]);
    if (!skill || skill.versionId !== versionId || !isExactArchitectureDesignSourceCandidate(skill)) return null;
    const [artifact] = row.artifacts;
    const name = "architecture-design-draft.json";
    if (artifact?.name !== name || artifact.objectKey !== `skill-trial-runs/${trialRunId}/${name}`) return null;
    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
        createHash("sha256").update(bytes).digest("hex") !== sha256) return null;
    const draft = BoundArchitectureDesignOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const input = await prepareArchitectureDesignTrial(deps.sources, actor, row.sampleInput);
    if (!input || input.source.projectId !== projectId || !isDeepStrictEqual(input.source, draft.source) ||
        !isDeepStrictEqual(input.dependencies, draft.dependencies) || !isDeepStrictEqual(input.components, draft.components)) return null;
    const components = new Map(input.components.map(component => [component.id, component]));
    const facts = input.dependencies.map((edge, index) => ({
      factId: "f" + (index + 1), component: edge.dependent, counterpart: edge.prerequisite,
      relation: "depends-on" as const,
      evidenceRef: edge.evidenceRef !== null && components.get(edge.dependent)?.evidenceRef != null &&
        components.get(edge.prerequisite)?.evidenceRef != null ? "s1" : null,
    }));
    return BoundTechnicalDocumentationInput.parse({
      syntheticOnly: true, docType: "architecture", audience: "author-team",
      readerTask: "review-component-relationships", locale, metadata, facts,
      sources: [{ sourceId: "s1", version: "0.2.0", sha256 }],
      provenance: { projectId, architecture, graph: {
        artifactId: input.source.artifactId, versionId: input.source.versionId, sha256: input.source.sha256,
      } },
    });
  } catch {
    return null;
  }
}

export function technicalDocumentationTrialScript(input: z.infer<typeof BoundTechnicalDocumentationInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { draft } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/draft.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'technical-documentation-draft.json'), JSON.stringify(draft(input)));",
    "console.log('Technical documentation draft prepared for human review.');",
    "```",
  ].join("\n");
}

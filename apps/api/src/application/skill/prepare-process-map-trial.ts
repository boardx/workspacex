import { createHash } from "node:crypto";
import { BoundProcessMapOutput, ProcessMapDraftReadInput, BoundProcessMapInput, ProcessMapSourceTrialRequest, SyntheticProcessMapInput } from "@repo/contracts/process-map-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { AgentRunStore, PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "42dedf64c752776c8871e02b2a12ca4838f8acf8fd108b05d618e1a37cf4453e";

export function isExactProcessMapSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "process-mapping" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareProcessMapTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundProcessMapInput> | null> {
  try {
    const request = ProcessMapSourceTrialRequest.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const { projectId, source } = request.data;
    const { metadata, bytes } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256) return null;

    const log = SyntheticProcessMapInput.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (!log.success) return null;
    const { handoff, observations } = log.data;
    if (handoff.fromLane === handoff.toLane ||
        new Set(observations.map(item => item.evidenceId)).size !== observations.length ||
        observations.some(item => item.startedAtMs < item.queuedAtMs)) return null;

    const input = BoundProcessMapInput.safeParse({
      ...log.data,
      source: { artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
    });
    return input.success ? input.data : null;
  } catch {
    return null;
  }
}

export function processMapTrialScript(input: z.infer<typeof BoundProcessMapInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/measure.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'process-map-draft.json'), JSON.stringify(method.measure(input)));",
    "console.log('Unconfirmed process map draft saved.');",
    "```",
  ].join("\n");
}


export async function readCurrentProcessMapDraft(deps: {
  sources: CurrentProjectSourceBytes;
  store: Pick<import("./trial-run-async-ports").SkillTrialRunStore, "findForActor">;
  runs: Pick<AgentRunStore, "readPinnedSkills">;
  objects: Pick<import("../artifact/ports").ObjectStore, "get">;
}, actor: { orgId: OrgId; userId: string; projectId: string }, input: z.infer<typeof ProcessMapDraftReadInput>) {
  const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: input.trialRunId });
  if (row?.status !== "succeeded" || row.versionId !== input.versionId || row.artifacts.length !== 1) return null;
  const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
  if (!skill || !isExactProcessMapSourceCandidate(skill)) return null;

  const request = ProcessMapSourceTrialRequest.safeParse(parseJson(row.sampleInput));
  if (!request.success || request.data.projectId !== actor.projectId) return null;
  const artifact = row.artifacts[0]!;
  const name = "process-map-draft.json";
  if (artifact.name !== name || artifact.objectKey !== `skill-trial-runs/${row.id}/${name}`) return null;
  const bytes = await deps.objects.get(artifact.objectKey);
  if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
      createHash("sha256").update(bytes).digest("hex") !== input.expectedSha256) return null;

  const draft = BoundProcessMapOutput.safeParse(parseJson(Buffer.from(bytes).toString("utf8")));
  if (!draft.success) return null;
  const prepared = await prepareProcessMapTrial(deps.sources, actor, row.sampleInput);
  if (!prepared || draft.data.processKey !== prepared.processKey ||
      draft.data.source.artifactId !== prepared.source.artifactId ||
      draft.data.source.versionId !== prepared.source.versionId ||
      draft.data.source.sha256 !== prepared.source.sha256) return null;
  return { status: "read" as const, receipt: { trialRunId: row.id, versionId: row.versionId, sha256: input.expectedSha256 }, draft: draft.data };
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}

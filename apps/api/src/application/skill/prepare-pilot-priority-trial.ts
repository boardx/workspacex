import { z } from "zod";
import { PilotPriorityInput } from "@repo/contracts/pilot-priority-candidate";
import type { OrgId } from "../../domain/org-id";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const coordinate = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/);
const source = z.object({ versionId: z.string().uuid(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const request = z.object({ projectId: z.string().uuid(), processKey: coordinate, planInstanceRef: coordinate, source }).strict();
const evidence = z.object({ processKey: coordinate, planInstanceRef: coordinate, input: PilotPriorityInput }).strict();

export async function preparePilotPriorityTrial(
  policy: SyntheticTrialProject | undefined,
  reader: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;
    const { projectId, processKey, planInstanceRef, source } = request.parse(JSON.parse(sampleInput));
    if (projectId !== scope.projectId) return null;
    const { metadata, bytes } = await reader.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (!bytes.length || bytes.length > 32_768 || bytes.length !== metadata.sizeBytes ||
        metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;
    const file = evidence.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (file.processKey !== processKey || file.planInstanceRef !== planInstanceRef) return null;
    return { input: file.input, binding: { projectId, processKey, planInstanceRef, ...source, artifactId: metadata.artifactId } };
  } catch {
    return null;
  }
}

export function pilotPriorityTrialScript(prepared: NonNullable<Awaited<ReturnType<typeof preparePilotPriorityTrial>>>) {
  const base64 = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "const fs = require('node:fs'), path = require('node:path');",
    "const { plan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/plan.cjs'));",
    `const { input, binding } = JSON.parse(Buffer.from('${base64}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'pilot-priority-draft.json'), JSON.stringify({ ...plan(input), binding }));",
  ].join("\n");
}

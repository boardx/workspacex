import {
  BoundFunctionalTriageInput, FunctionalTriageSourceRequest, FunctionalObservationSource,
} from "@repo/contracts/functional-triage-candidate";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const candidateDigest = "b81a062a2f9b696380bab23c2e009326534cd1adcbed94d196cad4a7f2b69dbb";
type SourceRef = z.infer<typeof FunctionalTriageSourceRequest>["baseline"];

export function isExactFunctionalTriageSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "debugging" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareFunctionalTriageTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundFunctionalTriageInput> | null> {
  try {
    const request = FunctionalTriageSourceRequest.parse(JSON.parse(sampleInput));
    const { projectId } = request;
    const read = async (ref: SourceRef) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes ||
          metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) throw new Error("Functional observation source mismatch");
      return {
        source: { ...ref, artifactId: metadata.artifactId },
        raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [baseline, candidate] = await Promise.all([read(request.baseline), read(request.candidate)]);
    if (baseline.source.artifactId === candidate.source.artifactId) return null;
    const left = FunctionalObservationSource.parse(baseline.raw);
    const right = FunctionalObservationSource.parse(candidate.raw);
    if (left.kind !== "baseline" || right.kind !== "candidate" || left.caseSetId !== right.caseSetId) return null;
    const leftRows = new Map(left.rows.map(row => [row.checkId, row]));
    const rightRows = new Map(right.rows.map(row => [row.checkId, row]));
    if (leftRows.size !== left.rows.length || rightRows.size !== right.rows.length) return null;
    const observations = [];
    for (const checkId of new Set([...leftRows.keys(), ...rightRows.keys()])) {
      const first = leftRows.get(checkId);
      const second = rightRows.get(checkId);
      const area = first?.area ?? second?.area;
      if (!area || (first && second && first.area !== second.area)) return null;
      observations.push({
        checkId, area, baseline: first?.observed ?? "unknown", candidate: second?.observed ?? "unknown",
        baselineEvidence: first?.evidenceRef ?? null, candidateEvidence: second?.evidenceRef ?? null,
      });
    }
    return BoundFunctionalTriageInput.parse({
      syntheticOnly: true, scope: "offline-functional-qa", observations,
      sources: { projectId, caseSetId: left.caseSetId, baseline: baseline.source, candidate: candidate.source },
    });
  } catch {
    return null;
  }
}

export function functionalTriageTrialScript(input: z.infer<typeof BoundFunctionalTriageInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { triage } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/triage.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'functional-triage-draft.json'), JSON.stringify(triage(input)));",
    "console.log('Functional observation draft prepared for human review.');",
    "```",
  ].join("\n");
}

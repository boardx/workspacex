import { DataValidationRatioCandidateInput } from "@repo/contracts/data-validation-ratio-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "bf597f01d23c1d15ffdbcc73e9285f7e71720be9da496bf9f377399b0c6af802";
const physicalRef = DataValidationRatioCandidateInput.shape.datasetRef.omit({
  projectId: true,
  sourceId: true,
}).extend({ artifactId: z.string().min(1).max(100) });
const trustedRequest = z.object({
  syntheticOnly: z.literal(true),
  compatibility: z.literal("S158-project-ratio-v1"),
  projectId: DataValidationRatioCandidateInput.shape.projectId,
  observations: physicalRef,
  contract: physicalRef,
  claim: physicalRef,
}).strict();
const fixture = trustedRequest.pick({ syntheticOnly: true, projectId: true });
const observationFile = fixture.extend({
  kind: z.literal("observations"),
  rows: DataValidationRatioCandidateInput.shape.observations,
});
const contractFile = fixture.extend({
  kind: z.literal("metric-contract"),
  definition: DataValidationRatioCandidateInput.shape.metricContract.omit({
    projectId: true,
    versionId: true,
    contractSha256: true,
  }),
});
const claimFile = fixture.extend({
  kind: z.literal("ratio-claim"),
  observations: physicalRef,
  contract: physicalRef,
  window: DataValidationRatioCandidateInput.shape.claim.shape.window,
  figures: DataValidationRatioCandidateInput.shape.claim.shape.figures,
});

type PhysicalRef = z.infer<typeof physicalRef>;

export function isExactDataValidationRatioCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "data-validation" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

function sameRef(a: PhysicalRef, b: PhysicalRef): boolean {
  return a.artifactId === b.artifactId && a.versionId === b.versionId && a.sha256 === b.sha256;
}

/** Prepare exact S158 4.0.0 input from three current sources in the selected test project. */
export async function prepareDataValidationRatioTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const scopedActor = await resolveSyntheticTrialActor(projectPolicy, actor);
  if (!scopedActor) return null;

  try {
    const request = trustedRequest.parse(JSON.parse(sampleInput));
    const { projectId } = scopedActor;
    const refs = [request.observations, request.contract, request.claim];
    if (request.projectId !== projectId || new Set(refs.map(ref => ref.artifactId)).size !== refs.length ||
        new Set(refs.map(ref => ref.versionId)).size !== refs.length) return null;

    const read = async (ref: PhysicalRef, maxBytes: number): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(scopedActor.orgId, scopedActor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (bytes.byteLength > maxBytes || bytes.byteLength !== metadata.sizeBytes ||
          metadata.artifactId !== ref.artifactId || metadata.versionId !== ref.versionId ||
          metadata.contentHash !== ref.sha256 || versionContentHash([computeContentHash(bytes)]) !== ref.sha256) {
        throw new Error("S158_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };

    const [observationData, contractData, claimData] = await Promise.all([
      read(request.observations, 2 * 1024 * 1024),
      read(request.contract, 16 * 1024),
      read(request.claim, 16 * 1024),
    ]);
    const observations = observationFile.parse(observationData);
    const contract = contractFile.parse(contractData);
    const claim = claimFile.parse(claimData);
    if ([observations, contract, claim].some(file => file.projectId !== projectId) ||
        !sameRef(claim.observations, request.observations) || !sameRef(claim.contract, request.contract)) return null;

    const metricContract = {
      ...contract.definition, projectId, versionId: request.contract.versionId, contractSha256: request.contract.sha256,
    };
    // Use the unchanged 4.0.0 payload representation. Its snapshot binds
    // ordered logical rows independently of the artifact hash checked above.
    const logicalRows = observations.rows.map(row => [row.observationId, row.observedAt, row.eligible, row.converted]);
    const input = DataValidationRatioCandidateInput.parse({
      syntheticOnly: true,
      projectId,
      datasetRef: {
        projectId, sourceId: request.observations.artifactId, versionId: request.observations.versionId,
        sha256: computeContentHash(Buffer.from(JSON.stringify(logicalRows))),
      },
      metricContract,
      evaluationWindow: claim.window,
      claim: { metricContract, window: claim.window, figures: claim.figures },
      observations: observations.rows,
    });
    return {
      input,
      sources: { observations: request.observations, contract: request.contract, claim: request.claim },
    };
  } catch {
    return null;
  }
}

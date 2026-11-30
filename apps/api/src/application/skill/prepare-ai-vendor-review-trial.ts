import { AiVendorReviewCandidateInput } from "@repo/contracts/ai-vendor-review-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "86861f836294753770f34253f09de2f0f488014f3a9846761a09df8bc2c3a938";
const { scope, fixturePolicy, criteria, observations } = AiVendorReviewCandidateInput.shape;
const { anchor } = fixturePolicy.shape;
const ref = fixturePolicy.omit({ anchor: true });
const request = z.object({
  syntheticOnly: z.literal(true), compatibility: z.literal("S126-project-vendor-review-v1"),
  scope, policy: ref, packet: ref,
}).strict();
const marker = { syntheticOnly: z.literal(true), scope };
const policyFile = z.object({
  ...marker, kind: z.literal("ai-vendor-fixture-policy"), anchor, packet: ref,
  criteria: z.array(criteria.element.omit({ expectedSource: true }).extend({ expectedAnchor: anchor })).min(1).max(4),
}).strict();
const packetFile = z.object({
  ...marker, kind: z.literal("ai-vendor-evidence"), observations: z.array(observations.element
    .omit({ source: true, projectId: true, vendorRef: true }).extend({ anchor })).max(30),
}).strict();

export function isExactAiVendorReviewCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "ai-vendor-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

export async function prepareAiVendorReviewTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(policy, actor);
  if (!trusted) return null;
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== trusted.projectId || parsed.policy.sourceId === parsed.packet.sourceId ||
        parsed.policy.versionId === parsed.packet.versionId) return null;

    const read = async ({ sourceId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(trusted.orgId, trusted.userId, trusted.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== sourceId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S126_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
    };
    const [rawPolicy, rawPacket] = await Promise.all([read(parsed.policy), read(parsed.packet)]);
    const fixture = policyFile.parse(rawPolicy);
    const packet = packetFile.parse(rawPacket);
    const matchesScope = (file: { scope: z.infer<typeof scope> }) =>
      file.scope.projectId === trusted.projectId && file.scope.vendorRef === parsed.scope.vendorRef;
    if (!matchesScope(fixture) || !matchesScope(packet) || fixture.packet.sourceId !== parsed.packet.sourceId ||
        fixture.packet.versionId !== parsed.packet.versionId || fixture.packet.sha256 !== parsed.packet.sha256) return null;

    return AiVendorReviewCandidateInput.parse({
      syntheticOnly: true,
      scope: parsed.scope,
      fixturePolicy: { ...parsed.policy, anchor: fixture.anchor },
      criteria: fixture.criteria.map(({ expectedAnchor, ...criterion }) => ({
        ...criterion, expectedSource: { ...parsed.packet, anchor: expectedAnchor },
      })),
      observations: packet.observations.map(({ anchor, ...observation }) => ({
        ...observation, ...parsed.scope, source: { ...parsed.packet, anchor },
      })),
    });
  } catch {
    return null;
  }
}

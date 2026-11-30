import { createHash } from "node:crypto";
import { canonicalSkillPackageManifest } from "@repo/contracts/skill-package-manifest";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { prepareNativeSkillArtifactHandoff } from "../../src/application/agent-run/prepare-native-skill-artifact-handoff";
import type { AgentArtifactDeliverySource } from "../../src/application/files/agent-artifact-delivery-source";
import { toOrgId } from "../../src/domain/org-id";

const hash = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const content = Buffer.from('{"observed":18}');
const ref = { artifactId: "report", versionId: "report-version-2", expectedSha256: hash(content) };
const orgId = toOrgId("org-1");
const base = { orgId, userId: "current-member", projectId: "project-1", threadId: "thread-1" };
const pin = (stableName: string, versionId: string) => ({
  stableName, package: { skillId: `id-${stableName}`, versionId, files: [{
    path: "SKILL.md", contentBase64: Buffer.from(stableName).toString("base64"), mediaType: "text/markdown", digest: hash(stableName),
  }] },
});
const producerPin = pin("collect-observations", "collector-v4");
const consumerPin = pin("verify-totals", "verifier-v7");
const scope = { ...base, runId: "consumer-run", pins: [producerPin, consumerPin] };
const consumer = { stableName: consumerPin.stableName, versionId: consumerPin.package.versionId,
  inputSchema: z.object({ observed: z.number().int() }).strict() };
const execution = {
  contractVersion: 1, factId: "verified-source-fact", stage: "execution_succeeded",
  toolCallId: "source-call", skillId: producerPin.package.skillId, skillStableName: producerPin.stableName,
  skillVersion: producerPin.package.versionId, packageDigest: hash(canonicalSkillPackageManifest(producerPin.package.files)),
};
const proof = { orgId, projectId: base.projectId, threadId: base.threadId, runId: "producer-run", artifact: ref, execution };
const resolved = {
  version: { versionId: ref.versionId, artifactId: ref.artifactId, projectId: base.projectId, objectKey: "opaque",
    mime: "application/json", sizeBytes: content.length, contentHash: ref.expectedSha256, ingestionStatus: "STORED" },
  decision: { allowed: true },
};

function fixture() {
  const resolve = vi.fn().mockResolvedValue(resolved);
  const readBytes = vi.fn().mockResolvedValue(content);
  const readProof = vi.fn().mockResolvedValue(proof);
  const deps = { artifacts: { resolve, readBytes } as AgentArtifactDeliverySource, producer: { resolve: readProof } };
  return { deps, resolve, readBytes, readProof };
}

describe("native Skill artifact handoff verification", () => {
  it("uses an exact, authorized saved result as typed data with pinned provenance", async () => {
    const { deps, resolve, readProof, readBytes } = fixture();
    const actual = await prepareNativeSkillArtifactHandoff(deps, scope, consumer, ref);
    expect(actual).toMatchObject({ input: { observed: 18 }, provenance: {
      artifact: ref, sourceRunId: "producer-run", sourceToolCallId: "source-call", sourceFactId: "verified-source-fact",
      producer: { versionId: "collector-v4", packageDigest: execution.packageDigest },
      consumer: { versionId: "verifier-v7" },
    } });
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(resolve).toHaveBeenCalledWith({ orgId, userId: base.userId, artifactId: ref.artifactId, versionId: ref.versionId });
    expect(readProof).toHaveBeenCalledWith(base, ref);
    expect(readBytes).toHaveBeenCalledWith("opaque");
    expect(JSON.stringify(actual)).not.toContain("opaque");
  });

  it("refuses manifests, body reads, failed executions, foreign proofs and altered exact pins before reading output", async () => {
    const { stage: _, toolCallId: __, ...identity } = execution;
    for (const wrong of [
      null,
      { ...proof, execution: { ...identity, stage: "metadata_discovered" } },
      { ...proof, execution: { ...identity, stage: "body_read", readPath: "/skills/collect-observations/SKILL.md" } },
      { ...proof, execution: { ...execution, stage: "execution_failed", errorCode: "FAILED" } },
      { ...proof, threadId: "foreign-thread" }, { ...proof, orgId: "foreign-org" },
      { ...proof, runId: scope.runId },
      { ...proof, artifact: { ...ref, versionId: "another-version" } },
      { ...proof, execution: { ...execution, skillVersion: "old-version" } },
      { ...proof, execution: { ...execution, packageDigest: "b".repeat(64) } },
    ]) {
      const f = fixture();
      f.readProof.mockResolvedValue(wrong);
      await expect(prepareNativeSkillArtifactHandoff(f.deps, scope, consumer, ref)).rejects
        .toThrow(/^NATIVE_SKILL_HANDOFF_UNAVAILABLE$/);
      expect(f.readBytes).not.toHaveBeenCalled();
    }
  });

  it("refuses caller-minted authority and a missing or ambiguous consumer package", async () => {
    const { deps, resolve } = fixture();
    await expect(prepareNativeSkillArtifactHandoff(deps, scope, consumer, { ...ref, proof }))
      .rejects.toThrow("NATIVE_SKILL_HANDOFF_UNAVAILABLE");
    for (const pins of [[producerPin], [producerPin, consumerPin, pin(consumerPin.stableName, "alternate")]]) {
      await expect(prepareNativeSkillArtifactHandoff(deps, { ...scope, pins }, consumer, ref))
        .rejects.toThrow("NATIVE_SKILL_HANDOFF_UNAVAILABLE");
    }
    expect(resolve).not.toHaveBeenCalled();

    const missingProducer = fixture();
    await expect(prepareNativeSkillArtifactHandoff(missingProducer.deps, { ...scope, pins: [consumerPin] }, consumer, ref))
      .rejects.toThrow("NATIVE_SKILL_HANDOFF_UNAVAILABLE");
    expect(missingProducer.readBytes).not.toHaveBeenCalled();
  });

  it("refuses unavailable, unstored or oversized artifacts and detects byte changes or late revocation", async () => {
    for (const wrong of [
      null, { ...resolved, decision: { allowed: false } },
      { ...resolved, version: { ...resolved.version, ingestionStatus: "PENDING" } },
      { ...resolved, version: { ...resolved.version, sizeBytes: 65537 } },
    ]) {
      const f = fixture();
      f.resolve.mockResolvedValue(wrong);
      await expect(prepareNativeSkillArtifactHandoff(f.deps, scope, consumer, ref))
        .rejects.toThrow("NATIVE_SKILL_HANDOFF_UNAVAILABLE");
      expect(f.readProof).not.toHaveBeenCalled();
      expect(f.readBytes).not.toHaveBeenCalled();
    }
    const altered = fixture();
    altered.readBytes.mockResolvedValue(Buffer.from('{"observed":19}'));
    await expect(prepareNativeSkillArtifactHandoff(altered.deps, scope, consumer, ref))
      .rejects.toThrow("NATIVE_SKILL_HANDOFF_UNAVAILABLE");

    const revoked = fixture();
    revoked.resolve.mockResolvedValueOnce(resolved).mockResolvedValueOnce(null);
    await expect(prepareNativeSkillArtifactHandoff(revoked.deps, scope, consumer, ref))
      .rejects.toThrow("NATIVE_SKILL_HANDOFF_UNAVAILABLE");

    const relinked = fixture();
    relinked.resolve.mockResolvedValueOnce(resolved).mockResolvedValueOnce({
      ...resolved, version: { ...resolved.version, objectKey: "current-different-object" },
    });
    await expect(prepareNativeSkillArtifactHandoff(relinked.deps, scope, consumer, ref))
      .rejects.toThrow("NATIVE_SKILL_HANDOFF_UNAVAILABLE");

    const badSchema = fixture();
    await expect(prepareNativeSkillArtifactHandoff(badSchema.deps, scope,
      { ...consumer, inputSchema: z.object({ total: z.number() }).strict() }, ref))
      .rejects.toThrow("NATIVE_SKILL_HANDOFF_UNAVAILABLE");
  });
});

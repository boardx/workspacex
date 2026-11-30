import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { canonicalSkillPackageManifest } from "@repo/contracts/skill-package-manifest";
import { SkillActivityFact } from "@repo/contracts/skill-activity";
import { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import type { AgentArtifactDeliverySource } from "../files/agent-artifact-delivery-source";
import type { NativePins } from "./native-session-owner";

const id = z.string().min(1).max(256);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const MAX_JSON_BYTES = 64 * 1024;
const Reference = z.object({ artifactId: id, versionId: id, expectedSha256: sha256 }).strict();
const Producer = z.object({
  orgId: id,
  projectId: id,
  threadId: id,
  runId: id,
  artifact: Reference,
  execution: SkillActivityFact,
}).strict();
type Scope = {
  readonly orgId: OrgId;
  readonly userId: string;
  readonly projectId: string;
  readonly threadId: string;
  readonly runId: string;
  /** Exact authorized package set from the consumer's current native binding. */
  readonly pins: NativePins;
};

type VerifiedProducerSource = {
  /** Must resolve immutable executor-verified provenance linking a successful Skill
   * call to these exact output bytes. Reads, prompts and publication cannot supply it.
   */
  resolve(scope: Pick<Scope, "orgId" | "userId" | "projectId" | "threadId">, ref: z.infer<typeof Reference>): Promise<unknown>;
};

const digest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function exactPin(pins: NativePins, stableName: string) {
  const matches = pins.filter(pin => pin.stableName === stableName);
  if (matches.length !== 1) throw new Error();
  const { skillId, versionId, files } = matches[0]!.package;
  return { stableName, skillId, versionId, packageDigest: digest(canonicalSkillPackageManifest(files)) };
}

/** Internal contract for a future authorized native consumer. No production caller
 * exists until the native Skill executor can attest which invocation produced an artifact.
 */
export async function prepareNativeSkillArtifactHandoff<T>(
  deps: { artifacts: AgentArtifactDeliverySource; producer: VerifiedProducerSource },
  scope: Scope,
  consumer: { readonly stableName: string; readonly versionId: string; readonly inputSchema: z.ZodType<T> },
  rawReference: unknown,
) {
  try {
    const ref = Reference.parse(rawReference);
    const consumerPin = exactPin(scope.pins, consumer.stableName);
    if (consumerPin.versionId !== consumer.versionId) throw new Error();

    const { orgId, userId, projectId, threadId } = scope;
    const artifactRef = { orgId, userId, artifactId: ref.artifactId, versionId: ref.versionId };
    const authorized = await deps.artifacts.resolve(artifactRef);
    if (!authorized?.decision.allowed) throw new Error();
    const { version } = authorized;
    if (version.projectId !== projectId || version.artifactId !== ref.artifactId || version.versionId !== ref.versionId ||
        version.contentHash !== ref.expectedSha256 || version.ingestionStatus !== "STORED" ||
        version.mime !== "application/json" || !Number.isSafeInteger(version.sizeBytes) ||
        version.sizeBytes < 1 || version.sizeBytes > MAX_JSON_BYTES) throw new Error();

    const proof = Producer.parse(await deps.producer.resolve({ orgId, userId, projectId, threadId }, ref));
    const { execution } = proof;
    if (proof.orgId !== orgId || proof.projectId !== projectId || proof.threadId !== threadId ||
        proof.runId === scope.runId || !isDeepStrictEqual(proof.artifact, ref) ||
        execution.stage !== "execution_succeeded" || execution.skillStableName === consumer.stableName) {
      throw new Error();
    }
    const producerPin = exactPin(scope.pins, execution.skillStableName);
    if (producerPin.skillId !== execution.skillId || producerPin.versionId !== execution.skillVersion ||
        producerPin.packageDigest !== execution.packageDigest) throw new Error();

    const bytes = await deps.artifacts.readBytes(version.objectKey);
    if (!bytes || bytes.length !== version.sizeBytes || digest(bytes) !== ref.expectedSha256) throw new Error();
    const input = consumer.inputSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));

    const current = await deps.artifacts.resolve(artifactRef);
    if (!current?.decision.allowed || !isDeepStrictEqual(current.version, version)) throw new Error();

    return { input, provenance: {
      artifact: ref, sourceRunId: proof.runId, sourceToolCallId: execution.toolCallId,
      sourceFactId: execution.factId, producer: producerPin, consumer: consumerPin,
    } };
  } catch {
    throw new Error("NATIVE_SKILL_HANDOFF_UNAVAILABLE");
  }
}

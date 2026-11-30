import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import { z } from "zod";
import { DiscoveryCriteriaCandidateInput } from "@repo/contracts/discovery-criteria-candidate";
import type { OrgId } from "../../domain/org-id";
import type { CurrentProjectSourceBytes } from "./project-source-reader";

const id = z.string().min(1).max(160);
const sourceRef = z.object({
  artifactId: id,
  versionId: id,
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
}).strict();

/** Prepare structured interview criteria fixtures from an exact project file. The actor and project
 * come from the authenticated host context. File authorization establishes provenance,
 * not verified participant evidence, actual research, or approval to contact participants.
 */
export async function prepareS061DiscoveryCriteriaSource(
  reader: CurrentProjectSourceBytes,
  context: { readonly orgId: OrgId; readonly userId: string; readonly projectId: string },
  rawReference: unknown,
) {
  const reference = sourceRef.safeParse(rawReference);
  if (!reference.success || !context.userId || !context.projectId) return { status: "unavailable" } as const;
  const ref = reference.data;

  try {
    const { metadata, bytes } = await reader.readCurrentBytes(
      context.orgId, context.userId, context.projectId,
      { versionId: ref.versionId, expectedSha256: ref.sha256 },
    );
    if (metadata.artifactId !== ref.artifactId ||
        metadata.versionId !== ref.versionId ||
        metadata.contentHash !== ref.sha256 ||
        metadata.sizeBytes !== bytes.byteLength ||
        bytes.byteLength > 256 * 1024 ||
        versionContentHash([computeContentHash(bytes)]) !== ref.sha256) {
      return { status: "unavailable" } as const;
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const input = DiscoveryCriteriaCandidateInput.safeParse(JSON.parse(text));
    if (!input.success) return { status: "unavailable" } as const;

    return {
      status: "ready",
      input: input.data,
      origin: { projectId: context.projectId, ...ref, inputAuthority: "fixture-declared-project-file" },
    } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}

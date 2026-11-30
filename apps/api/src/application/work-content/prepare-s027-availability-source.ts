import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import { z } from "zod";
import { MeetingAvailabilityCandidateInput } from "@repo/contracts/meeting-availability-candidate";
import type { OrgId } from "../../domain/org-id";
import type { CurrentProjectSourceBytes } from "./project-source-reader";

const id = z.string().min(1).max(160);
const sourceRef = z.object({
  artifactId: id,
  versionId: id,
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
}).strict();

/** Prepare offline declared availability from an exact project file. The actor and project
 * come from the authenticated host context. File authorization establishes provenance,
 * not actual calendar availability, attendee approval or permission to contact anyone.
 */
export async function prepareS027AvailabilitySource(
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
    const input = MeetingAvailabilityCandidateInput.safeParse(JSON.parse(text));
    if (!input.success) return { status: "unavailable" } as const;

    return {
      status: "ready",
      input: input.data,
      origin: { projectId: context.projectId, ...ref, availabilityAuthority: "stated-project-file" },
    } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}

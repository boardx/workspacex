import { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "./project-source-reader";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/);
const Request = z.object({
  claim: z.object({ claimId: id, text: z.string().min(1).max(2000).regex(/\S/u) }).strict(),
  evidenceId: id,
  versionId: id,
  expectedSha256: z.string().regex(/^[a-f0-9]{64}$/),
  quote: z.string().min(1).max(2000).regex(/\S/u),
  anchor: z.object({
    kind: z.literal("utf8-byte-range"),
    start: z.number().int().min(0).max(262144),
    end: z.number().int().min(1).max(262144),
  }).strict().refine(anchor => anchor.start < anchor.end),
}).strict();

/** Checks a supplied locator against exact UTF-8 bytes. It does not appraise the claim. */
export async function verifyProjectQuote(
  reader: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  raw: unknown,
) {
  const parsed = Request.safeParse(raw);
  if (!parsed.success) return { status: "unavailable" } as const;
  const { claim, evidenceId, versionId, expectedSha256, quote, anchor } = parsed.data;
  try {
    const { bytes, metadata } = await reader.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, { versionId, expectedSha256 });
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) return { status: "unavailable" } as const;
    const expected = Buffer.from(quote, "utf8");
    if (anchor.end > bytes.byteLength || expected.toString("utf8") !== quote ||
        !Buffer.from(bytes.subarray(anchor.start, anchor.end)).equals(expected)) {
      return { status: "quote-not-found" } as const;
    }
    return {
      status: "verified-verbatim" as const,
      claimId: claim.claimId,
      evidenceId,
      source: { versionId: metadata.versionId, contentHash: metadata.contentHash, anchor },
    };
  } catch (error) {
    return { status: error instanceof ProjectSourceVersionStale ? "stale" : "unavailable" } as const;
  }
}

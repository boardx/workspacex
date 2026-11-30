import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { deepStrictEqual, strictEqual } from "node:assert";
import { test } from "node:test";
import { SyntheticEvidenceReviewOutput } from "@repo/contracts/evidence-review-candidate";
import { prepareEvidenceReviewTrial } from "../../src/application/skill/prepare-evidence-review-trial";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("synthetic-d002"), userId: "member-a" };
const projectId = "research-fixture";
const quote = "metric=orders; scope=team; period=weekly; unit=items; value=18";
const prefix = "例🙂\n";
const bytes = Buffer.from(prefix + quote + "\n");
const source = {
  versionId: "fixture-v1", contentHash: createHash("sha256").update(bytes).digest("hex"),
  anchor: { kind: "utf8-byte-range", start: Buffer.byteLength(prefix), end: Buffer.byteLength(prefix + quote) },
};
const envelope = {
  syntheticOnly: true, compatibility: "S171-project-evidence-trial-v1", projectId,
  claims: [{ claimId: "weekly", metric: "orders", scope: "team", period: "weekly", unit: "items", value: 19 }],
  observations: [{ claimId: "weekly", evidenceId: "uploaded-line", quote, source }],
};
const reader: CurrentProjectSourceBytes = {
  async readCurrentBytes(orgId, userId, scopedProject, locator) {
    deepStrictEqual([orgId, userId, scopedProject, locator], [
      actor.orgId, actor.userId, projectId, { versionId: source.versionId, expectedSha256: source.contentHash },
    ]);
    return { bytes, metadata: {
      artifactId: "fixture-upload", versionId: source.versionId, contentHash: source.contentHash, sizeBytes: bytes.length,
    } };
  },
};

test("supports exact UTF-8 byte anchors after a multibyte prefix and executes the immutable S171 method", async () => {
  const packed = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-evidence-review/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-evidence-review", packVersion: "0.1.0" }).skills[0]!;
  strictEqual(packed.semanticVersion, "1.0.1");
  strictEqual(skillContentDigest(packed), "692ada5703a9d21c28f8dc0774e7895d6cf1ebe0174564882e01bce190cc3ab6");
  const script = new URL("../../../../skills/work-evidence-review-candidate/evidence-review/scripts/review.cjs", import.meta.url);
  strictEqual(packed.files.find(file => file.path === "scripts/review.cjs")?.contentBase64, readFileSync(script).toString("base64"));
  const prepared = await prepareEvidenceReviewTrial(reader, actor, JSON.stringify(envelope), projectId);
  if (!prepared) throw new Error("S171 quote was not verified");
  const { review } = createRequire(import.meta.url)(script.pathname) as { review(input: typeof prepared): unknown };
  const result = SyntheticEvidenceReviewOutput.parse(review(prepared));
  deepStrictEqual(result.claims[0], {
    claimId: "weekly", allowedAssertion: "omit", certainty: "insufficient",
    links: [{ evidenceId: "uploaded-line", quote, source, relation: "contradicts" }],
  });
});

test("does not accept UTF-16 offsets for a UTF-8 byte anchor", async () => {
  const wrongAnchor = { ...source.anchor, start: prefix.length, end: prefix.length + quote.length };
  const request = { ...envelope, observations: [{ ...envelope.observations[0], source: { ...source, anchor: wrongAnchor } }] };
  strictEqual(await prepareEvidenceReviewTrial(reader, actor, JSON.stringify(request), projectId), null);
});

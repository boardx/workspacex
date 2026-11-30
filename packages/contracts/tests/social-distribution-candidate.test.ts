import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { SocialDistributionCandidateInput, SocialDistributionCandidateOutput } from "../src/social-distribution-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-social-distribution-candidate/social-distribution/scripts/prepare.cjs";
const { prepareDistributionReview } = require(script) as { prepareDistributionReview: (input: unknown) => unknown };
const scope = { projectId: "p", briefId: "brief", intent: "review-synthetic-social-distribution-readiness" };
const text = "New draft 🚀";
const ref = {
  projectId: "p", briefId: "brief", artifactId: "post", versionId: "v2", channel: "compact-feed",
  contentSha256: createHash("sha256").update(text).digest("hex"),
};
const variant = { ref, text, authorRef: "author", maxScalars: 11 };
const brand = {
  reviewId: "brand", reviewerRef: "reviewer-brand", appliesTo: ref, kind: "brand",
  source: { sourceId: "brand-evidence", versionId: "v3", sha256: "b".repeat(64), anchor: "record" },
  outcome: "no-objection-marked",
};
const rights = { ...brand, reviewId: "rights", reviewerRef: "reviewer-rights", kind: "usage-rights", source: { ...brand.source, sourceId: "rights-evidence" } };
const input = { syntheticOnly: true, scope, variants: [variant], reviews: [brand, rights] };
const run = (changes = {}) => SocialDistributionCandidateOutput.parse(prepareDistributionReview(SocialDistributionCandidateInput.parse({ ...input, ...changes })));

it("packs the exact tested readiness preparation", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-social-distribution/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/prepare.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("matches exact review receipts while returning no publishable text or authority", () => {
  const packet = run();
  expect(packet).toMatchObject({
    notAuthorizedForDistribution: true, humanReviewRequired: true,
    variants: [{ ref, scalarCount: 11, overBudget: false, readiness: "ready-for-human-distribution-review",
      checks: [{ kind: "brand", state: "no-objection-declared", matchedReviews: [brand] },
               { kind: "usage-rights", state: "no-objection-declared", matchedReviews: [rights] }],
    }],
  });
  expect(JSON.stringify(packet)).not.toContain(text);
});

it("holds an oversize variant without omitting review evidence", () => {
  expect(run({ variants: [{ ...variant, maxScalars: 10 }] })).toMatchObject({
    variants: [{ overBudget: true, readiness: "hold-for-review", checks: [{ matchedReviews: [brand] }, { matchedReviews: [rights] }] }],
  });
});

it("does not carry an old, wrong-channel or author review into exact readiness", () => {
  expect(run({ reviews: [
    { ...brand, appliesTo: { ...ref, versionId: "older" } },
    { ...rights, reviewerRef: "author" },
    { ...brand, reviewId: "wrong-channel", appliesTo: { ...ref, channel: "community-note" } },
  ] })).toMatchObject({ variants: [{
    readiness: "hold-for-review", checks: [{ state: "missing-exact-review" }, { state: "missing-exact-review" }],
    excludedReviews: [{ reviewId: "brand", reason: "noncurrent-variant" }, { reviewId: "rights", reason: "author-is-reviewer" },
      { reviewId: "wrong-channel", reason: "noncurrent-variant" }],
  }] });
});

it("preserves requested changes and contradictory records for human review", () => {
  const changed = { ...brand, reviewId: "revision", outcome: "revision-needed" };
  expect(run({ reviews: [brand, changed, rights] })).toMatchObject({
    variants: [{ readiness: "hold-for-review", checks: [{ state: "conflicting-reviews", matchedReviews: [brand, changed] }, {}] }],
  });
  expect(run({ reviews: [changed, rights] })).toMatchObject({
    variants: [{ readiness: "hold-for-review", checks: [{ state: "revision-needed" }, {}] }],
  });
});

it.each([
  [{ variants: [variant, variant] }, "S054_DUPLICATE_ID"],
  [{ reviews: [brand, brand] }, "S054_DUPLICATE_ID"],
  [{ reviews: [{ ...brand, appliesTo: { ...ref, projectId: "different" } }] }, "S054_REVIEW_SCOPE_MISMATCH"],
  [{ variants: [{ ...variant, text: "changed" }] }, "S054_CONTENT_DIGEST_MISMATCH"],
])("fails closed on duplicate, foreign or changed content (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("rejects an actual provider, distribution command and approval field", () => {
  expect(() => run({ provider: "provider" })).toThrow();
  expect(() => run({ schedule: "soon" })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(SocialDistributionCandidateOutput.safeParse({ ...run(), approved: true }).success).toBe(false);
});

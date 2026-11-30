import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { OfferDraftingCandidateInput, OfferDraftingCandidateOutput } from "../src/offer-drafting-candidate";

const script = new URL("../../../skills/work-offer-drafting-candidate/offer-drafting/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-offer-drafting/0.1.0.json", import.meta.url);
type Input = z.input<typeof OfferDraftingCandidateInput>;
const { reviewTemplateSlots } = createRequire(import.meta.url)(script.pathname) as { reviewTemplateSlots: (input: Input) => unknown };
const template = { id: "fixture-template", versionId: "v1", sha256: "a".repeat(64) };
const header = { slot: "document-reference", section: "header" } as const;
const footer = { slot: "revision-label", section: "footer" } as const;
const routing = { slot: "review-routing-label", section: "review-routing" } as const;

function fixture(): Input {
  return { syntheticOnly: true, expectedTemplate: template, inspectedTemplate: template, requiredSlots: [header, footer], observedBlankSlots: [header, footer] };
}
function run(input: Input) {
  return OfferDraftingCandidateOutput.parse(reviewTemplateSlots(OfferDraftingCandidateInput.parse(input)));
}
it("packs the exact reviewed script and recognizes complete blank administrative slots", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("0.1.0");
  expect(skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs")).contentBase64)
    .toBe(readFileSync(script).toString("base64"));
  expect(run(fixture())).toMatchObject({ status: "review-ready", humanReviewRequired: true });
});
it("reports missing, repeated, misplaced and unexpected placeholders", () => {
  const input = fixture();
  expect(run({ ...input, observedBlankSlots: [header, header, routing] })).toMatchObject({
    status: "repair-needed", slots: [{ status: "repeated" }, { status: "missing" }], unexpectedSlots: [routing],
  });
  expect(run({ ...input, observedBlankSlots: [{ ...header, section: "footer" }, footer] }).slots[0]?.status).toBe("wrong-section");
});
it("fails closed on changed edition and rejects ambiguous or filled template data", () => {
  const input = fixture();
  expect(run({ ...input, inspectedTemplate: { ...template, versionId: "v2" } })).toMatchObject({
    status: "template-coordinate-mismatch", slots: [{ status: "unverified" }, { status: "unverified" }],
  });
  expect(() => run({ ...input, requiredSlots: [header, header] })).toThrow("S132_AMBIGUOUS_TEMPLATE_STRUCTURE");
  expect(OfferDraftingCandidateInput.safeParse({ ...input, observedBlankSlots: [{ ...header, value: "person-data" }] }).success).toBe(false);
});

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { AdCreativeCandidateInput, AdCreativeCandidateOutput } from "../src/ad-creative-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-ad-creative-candidate/ad-creative/scripts/assemble.cjs";
const { assembleCreativeComparison } = require(script) as { assembleCreativeComparison: (input: unknown) => unknown };
const fragment = (fragmentId: string, slot: string, text: string) => ({
  fragmentId, slot, text, contextText: `Source: ${text}`, offset: 8,
  source: { sourceId: fragmentId, versionId: "v1", sha256: "a".repeat(64), anchor: "line" },
});
const headline = fragment("base", "headline", "Explore the guide");
const description = fragment("description", "description", "Use the template to plan your next draft.");
const disclosure = fragment("disclosure", "disclosure", "Synthetic working example.");
const replacement = fragment("replacement", "headline", "Plan your draft 🚀");
const changedDescription = fragment("description-extra", "description", "Read another sample.");
const alias = fragment("base-copy", "headline", headline.text);
const control = { headline: headline.fragmentId, description: description.fragmentId, disclosure: disclosure.fragmentId };
const variant = { variantId: "alpha", selection: { ...control, headline: replacement.fragmentId } };
const input = {
  syntheticOnly: true, scope: { projectId: "p", briefId: "brief", intent: "review-synthetic-creative-variants", locale: "en-US" },
  placement: "synthetic-card", axis: "headline", budgets: { headline: 17, description: 60, disclosure: 30 },
  fragments: [headline, description, disclosure, replacement, changedDescription, alias], control, alternatives: [variant],
};
const run = (changes = {}) => AdCreativeCandidateOutput.parse(assembleCreativeComparison(AdCreativeCandidateInput.parse({ ...input, ...changes })));

it("ships the exact tested creative assembly", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-ad-creative/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/assemble.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("changes only the declared axis and preserves exact references and Unicode scalar budget", () => {
  expect(run()).toMatchObject({
    axis: "headline", humanReviewRequired: true, control: { headline: { text: headline.text, source: headline.source } },
    alternatives: [{ status: "draft-for-review", flags: [], draft: {
      headline: { text: replacement.text, source: replacement.source }, description: { fragmentId: control.description },
      disclosure: { fragmentId: control.disclosure, source: disclosure.source },
    } }],
  });
});

it("holds unchanged and uncontrolled alternatives without releasing their text", () => {
  expect(run({ alternatives: [
    { ...variant, selection: { ...control, headline: alias.fragmentId } },
    { variantId: "beta", selection: { ...variant.selection, description: changedDescription.fragmentId } },
  ] })).toMatchObject({
    alternatives: [
      { status: "hold-for-review", draft: null, flags: ["no-effective-axis-change"] },
      { status: "hold-for-review", draft: null, flags: ["uncontrolled-slot-change"] },
    ],
  });
});

it("holds alternatives over budget and declines an unusable control", () => {
  const oversize = fragment("large", "headline", "An intentionally too long headline");
  expect(run({ fragments: [...input.fragments, oversize], alternatives: [{ ...variant, selection: { ...control, headline: oversize.fragmentId } }] }))
    .toMatchObject({ alternatives: [{ draft: null, status: "hold-for-review", flags: ["slot-over-budget"] }] });
  expect(() => run({ budgets: { ...input.budgets, headline: 16 } })).toThrow("S057_CONTROL_OVER_BUDGET");
});

it.each([
  [{ fragments: [...input.fragments, headline] }, "S057_DUPLICATE_ID"],
  [{ alternatives: [variant, variant] }, "S057_DUPLICATE_ID"],
  [{ control: { ...control, disclosure: description.fragmentId } }, "S057_FRAGMENT_SLOT_MISMATCH"],
  [{ fragments: [{ ...headline, text: "Unverified claim" }, ...input.fragments.slice(1)] }, "S057_NONVERBATIM_FRAGMENT"],
])("rejects conflicting source inputs (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("does not accept creative publication, audience targeting or performance claims", () => {
  expect(() => run({ destinationAccount: "live" })).toThrow();
  expect(() => run({ audience: [] })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(AdCreativeCandidateOutput.safeParse({ ...run(), predictedUplift: 10 }).success).toBe(false);
});

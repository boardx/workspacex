import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CopywritingCandidateInput, CopywritingCandidateOutput } from "../src/copywriting-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-copywriting-candidate/copywriting/scripts/assemble.cjs";
const { draftProductCopy } = require(script) as { draftProductCopy: (input: unknown) => unknown };
const fragment = (fragmentId: string, role: string, text: string) => ({
  fragmentId, role, text, sourceText: `From brief: ${text}`, offset: 12, reviewState: "available-for-draft",
  source: { sourceId: fragmentId, versionId: "v1", sha256: "a".repeat(64), anchor: "line" },
});
const headline = fragment("headline", "headline", "Guide update 🚀");
const description = fragment("description", "description", "Draft examples are available.");
const disclosure = fragment("disclosure", "disclosure", "Synthetic examples only.");
const selection = { headline: "headline", description: "description", disclosure: "disclosure" };
const input = {
  syntheticOnly: true,
  scope: { projectId: "p", briefId: "brief", intent: "draft-synthetic-product-microcopy", locale: "en-US" },
  surface: "fixture-product-card", targetAction: "review-guide", disclosurePolicy: "required-in-fixture",
  selection, fragments: [headline, description, disclosure], limits: { headline: 14, description: 40, disclosure: 30 },
};
const run = (changes = {}) => CopywritingCandidateOutput.parse(draftProductCopy(CopywritingCandidateInput.parse({ ...input, ...changes })));

it("packs the exact tested microcopy method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-copywriting/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/assemble.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("assembles the verified copy roles with evidence and a fixed next-step label at the Unicode boundary", () => {
  expect(run()).toMatchObject({
    humanReviewRequired: true, state: "draft-for-review", gaps: [],
    draft: { headline: { text: headline.text, source: headline.source, scalarCount: 14 },
      description: { text: description.text }, disclosure: { text: disclosure.text }, nextStepText: "Review the guide" },
  });
  expect(run({ targetAction: "review-checklist" }).draft?.nextStepText).toBe("Review the checklist");
});

it("withholds missing disclosure and unknown disclosure rules without making a legal determination", () => {
  expect(run({ selection: { ...selection, disclosure: null } })).toMatchObject({
    state: "held-for-review", draft: null, gaps: [{ kind: "fragment-missing", role: "disclosure" }],
  });
  expect(run({ disclosurePolicy: "unknown" })).toMatchObject({
    state: "held-for-review", draft: null, gaps: [{ kind: "disclosure-policy-unknown" }],
  });
  expect(run({ selection: { ...selection, disclosure: null }, disclosurePolicy: "not-required-in-fixture" })).toMatchObject({
    state: "draft-for-review", draft: { disclosure: null }, gaps: [],
  });
});

it("exposes unresolved or over-budget selected copy without leaking withheld text", () => {
  const result = run({ fragments: [headline, { ...description, reviewState: "unresolved" }, disclosure],
    limits: { ...input.limits, headline: 13 } });
  expect(result).toMatchObject({ state: "held-for-review", draft: null, gaps: [
    { kind: "fragment-over-budget", role: "headline" }, { kind: "fragment-unresolved", role: "description" },
  ] });
  expect(JSON.stringify(result)).not.toContain(description.text);
});

it.each([
  [{ fragments: [...input.fragments, headline] }, "S044_DUPLICATE_FRAGMENT"],
  [{ selection: { ...selection, headline: "description" } }, "S044_FRAGMENT_ROLE_MISMATCH"],
  [{ fragments: [{ ...headline, offset: 1 }, description, disclosure] }, "S044_FRAGMENT_NOT_VERBATIM"],
])("declines reference conflicts (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("declines unsupported locale, unrelated instructions and claimed publication", () => {
  expect(() => run({ scope: { ...input.scope, locale: "es-US" } })).toThrow();
  expect(() => run({ destination: "live" })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(CopywritingCandidateOutput.safeParse({ ...run(), publicationApproved: true }).success).toBe(false);
});

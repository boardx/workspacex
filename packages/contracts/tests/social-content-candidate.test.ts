import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { SocialContentCandidateInput, SocialContentCandidateOutput } from "../src/social-content-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-social-content-candidate/social-content/scripts/assemble.cjs";
const { assembleSocialDrafts } = require(script) as { assembleSocialDrafts: (input: unknown) => unknown };
const scope = { projectId: "p", briefId: "brief", intent: "draft-synthetic-social-content", locale: "en-US" };
const ref = (sourceId: string) => ({ sourceId, versionId: "v1", sha256: "4".repeat(64), anchor: "line" });
const fact = (factId: string, quote: string, required: boolean) => ({
  factId, required, quote, sourceText: `Entry: ${quote}`, offset: 7, source: ref(factId),
});
const title = fact("title", "Project update 🚀", true);
const launch = fact("launch", "Draft now available", true);
const optional = fact("extra", "Feedback from the internal team is welcome", false);
const input = {
  syntheticOnly: true, scope, titleFactId: title.factId, facts: [launch, title, optional],
  variants: [{ channel: "compact-feed", maxScalars: 38 }, { channel: "community-note", maxScalars: 120 }],
};
const run = (changes = {}) => SocialContentCandidateOutput.parse(assembleSocialDrafts(SocialContentCandidateInput.parse({ ...input, ...changes })));

it("packs the exact synthetic assembly method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-social-content/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/assemble.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("applies channel structure and keeps each required quote and source anchor", () => {
  expect(run()).toMatchObject({
    humanReviewRequired: true,
    variants: [
      { text: "Project update 🚀 · Draft now available", state: "draft-for-review", scalarCount: 38, omittedOptionalFactIds: ["extra"],
        coveredFacts: [{ factId: "title", source: title.source }, { factId: "launch", source: launch.source }],
      },
      { text: "Project update 🚀\n\nDraft now available\n\nFeedback from the internal team is welcome",
        coveredFacts: [{ factId: "title" }, { factId: "launch" }, { factId: "extra" }], omittedOptionalFactIds: [],
      },
    ],
  });
});

it("holds an over-budget required variant and skips optional facts separately", () => {
  const tiny = run({ variants: [{ channel: "compact-feed", maxScalars: 37 }] });
  expect(tiny.variants).toMatchObject([{
    state: "required-content-over-budget", text: null, coveredFacts: [], requiredFactIds: ["title", "launch"],
    omittedOptionalFactIds: ["extra"],
  }]);
  const short = fact("short", "OK", false);
  expect(run({ facts: [title, launch, optional, short], variants: [{ channel: "compact-feed", maxScalars: 43 }] }))
    .toMatchObject({ variants: [{ text: "Project update 🚀 · Draft now available · OK", omittedOptionalFactIds: ["extra"] }] });
});

it.each([
  [{ titleFactId: "extra" }, "S053_REQUIRED_TITLE_MISSING"],
  [{ facts: [title, launch, title] }, "S053_DUPLICATE_ID"],
  [{ variants: [input.variants[0], input.variants[0]] }, "S053_DUPLICATE_ID"],
  [{ facts: [title, { ...launch, quote: "A different benefit" }] }, "S053_QUOTE_NOT_VERBATIM"],
])("refuses ambiguous or fabricated references (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("declines publication fields, invalid Unicode and unsupported locale", () => {
  expect(() => run({ publishNow: true })).toThrow();
  expect(() => run({ scope: { ...scope, locale: "fr-FR" } })).toThrow();
  expect(() => run({ facts: [title, fact("invalid", "\uD800", false)] })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
});

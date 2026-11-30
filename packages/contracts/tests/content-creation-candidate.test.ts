import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ContentCreationCandidateInput, ContentCreationCandidateOutput } from "../src/content-creation-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-content-creation-candidate/content-creation/scripts/assemble.cjs";
const { assembleContentDraft } = require(script) as { assembleContentDraft: (input: unknown) => unknown };
const material = (materialId: string, pointId: string, excerpt: string) => ({
  materialId, pointId, excerpt, state: "available-for-draft", sourceText: `Source: ${excerpt}`, offset: 8,
  source: { sourceId: materialId, versionId: "v1", sha256: "a".repeat(64), anchor: "line" },
});
const statement = material("about", "purpose", "The example is a draft handoff.");
const copy = material("about-copy", "purpose", statement.excerpt);
const step = material("steps", "first-step", "Review the source checklist.");
const caveat = material("caveat", "readback", "Confirm the correct document version.");
const outline = [
  { sectionId: "first", role: "overview", requiredPointIds: ["purpose"] },
  { sectionId: "second", role: "process", requiredPointIds: ["first-step", "readback"] },
];
const input = {
  syntheticOnly: true, scope: { projectId: "p", briefId: "brief", intent: "assemble-synthetic-long-form-draft", locale: "en-US" },
  subjectLabel: "Draft handoff", outline, materials: [statement, copy, step, caveat],
};
const run = (changes = {}) => ContentCreationCandidateOutput.parse(assembleContentDraft(ContentCreationCandidateInput.parse({ ...input, ...changes })));

it("packages the exact tested content assembly method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-content-creation/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/assemble.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("creates ordered sections from exact source excerpts and retains identical provenance without repeating text", () => {
  expect(run()).toMatchObject({
    state: "draft-for-review", humanReviewRequired: true,
    sections: [
      { heading: "Overview", paragraphs: [statement.excerpt], coverage: [{
        pointId: "purpose", state: "ready", provenance: [
          { materialId: "about", source: statement.source }, { materialId: "about-copy", source: copy.source },
        ],
      }] },
      { heading: "Process", paragraphs: [step.excerpt, caveat.excerpt] },
    ],
  });
});

it("withholds a whole section with conflicting evidence while preserving a supported one", () => {
  const conflicting = material("altered", "first-step", "Archive the source checklist.");
  const result = run({ materials: [...input.materials, conflicting] });
  expect(result).toMatchObject({
    state: "partial-draft-for-review", sections: [{ paragraphs: [statement.excerpt] }, {
      paragraphs: null, coverage: [{ pointId: "first-step", state: "conflicting-evidence" }, { pointId: "readback", state: "ready" }],
    }],
  });
  expect(JSON.stringify(result)).not.toContain(conflicting.excerpt);
});

it("tracks missing, unresolved and out-of-brief inputs explicitly", () => {
  const unused = material("off", "unrelated", "Unused fixture text");
  const result = run({ materials: [statement, { ...copy, state: "unresolved" }, step, unused] });
  expect(result).toMatchObject({
    state: "evidence-needed", unusedMaterialIds: ["off"],
    sections: [{ paragraphs: null, coverage: [{ state: "unresolved-evidence" }] },
      { paragraphs: null, coverage: [{ state: "ready" }, { state: "missing-evidence" }] }],
  });
  expect(JSON.stringify(result)).not.toContain(unused.excerpt);
});

it.each([
  [{ outline: [outline[0], { ...outline[1], sectionId: "first" }] }, "S043_DUPLICATE_OUTLINE_OR_MATERIAL"],
  [{ outline: [outline[0], { ...outline[1], requiredPointIds: ["purpose"] }] }, "S043_DUPLICATE_OUTLINE_OR_MATERIAL"],
  [{ materials: [...input.materials, statement] }, "S043_DUPLICATE_OUTLINE_OR_MATERIAL"],
  [{ materials: [{ ...statement, excerpt: "Unsupported conclusion" }] }, "S043_EXCERPT_NOT_VERBATIM"],
])("rejects ambiguous or fabricated brief mappings (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("declines publication, unsupported locales and claims of approval", () => {
  expect(() => run({ publishNow: true })).toThrow();
  expect(() => run({ scope: { ...input.scope, locale: "fr-FR" } })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(ContentCreationCandidateOutput.safeParse({ ...run(), publicationApproved: true }).success).toBe(false);
});

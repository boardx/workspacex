import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { LegalChronologyCandidateInput, LegalChronologyCandidateOutput } from "@repo/contracts/legal-chronology-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-legal-chronology-candidate/legal-chronology/scripts/organize.cjs";
const { organize } = require(script) as { organize: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const event = (eventId: string) => ({ eventId, label: `Synthetic event ${eventId}` });
const statement = (eventId: string, statedOn: string | null, anchor: string) => ({ eventId, statedOn, source: source(anchor), anchor });
const a = event("first"), b = event("second"), c = event("third"), d = event("missing");
const aa = statement(a.eventId, "2026-11-25", "a");
const bb = statement(b.eventId, "2026-11-30", "b");
const cc = statement(c.eventId, "2026-11-30", "c");
const eventIndex = { source: source("index"), matterId: "matter", jurisdiction: "US", events: [c, b, a, d] };
const evidence = { source: source("evidence"), statements: [cc, aa, bb] };
const fixture = { syntheticOnly: true, intent: "organize-supplied-chronology-evidence", scope: { projectId: "synthetic", matterId: "matter", jurisdiction: "US" }, eventIndex, evidence };
const run = (changes = {}) => LegalChronologyCandidateOutput.parse(organize(LegalChronologyCandidateInput.parse({ ...fixture, ...changes })));

it("uses the exact executable included in the candidate pack", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-legal-chronology/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/organize.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("groups shared dates without inventing intraday ordering and preserves anchors", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review", sourceRefs: { eventIndex: eventIndex.source, evidence: evidence.source },
    chronology: [{ date: "2026-11-25", entries: [{ ...a, evidence: [aa] }] },
      { date: "2026-11-30", entries: [{ ...c, evidence: [cc] }, { ...b, evidence: [bb] }] }],
    unresolved: [{ ...d, status: "date-unknown", evidence: [] }], humanDecisionRequired: true,
  });
});

it("withholds competing dates and incomplete date evidence", () => {
  const conflicting = statement(a.eventId, "2026-11-26", "a2");
  const missing = statement(c.eventId, null, "unknown");
  expect(run({ evidence: { ...evidence, statements: [cc, aa, bb, conflicting, missing] } })).toMatchObject({
    chronology: [{ date: "2026-11-30", entries: [{ ...b, evidence: [bb] }] }],
    unresolved: [
      { ...c, status: "date-incomplete", evidence: [cc, missing] },
      { ...a, status: "conflicting-dates", evidence: [aa, conflicting] },
      { ...d, status: "date-unknown" },
    ],
    recommendedActions: ["collect-missing-dates", "review-conflicting-dates", "review-assembled-chronology"],
  });
});

it("keeps complete evidence for a date review-only", () => {
  expect(run({ eventIndex: { ...eventIndex, events: [a, b, c] } })).toMatchObject({
    summary: "pending-human-review", unresolved: [], validation: { allEventsDated: true }, humanDecisionRequired: true,
  });
});

it("suppresses evidence under wrong overlay and refuses duplicate or unindexed evidence", () => {
  expect(run({ scope: { ...fixture.scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", chronology: [], unresolved: [], recommendedActions: ["select-matching-event-index"],
  });
  expect(() => run({ evidence: { ...evidence, statements: [aa, aa] } })).toThrow("S119_DUPLICATE_SOURCE_ANCHOR");
  expect(() => run({ evidence: { ...evidence, statements: [statement("other", null, "x")] } })).toThrow("S119_UNINDEXED_EVENT");
});

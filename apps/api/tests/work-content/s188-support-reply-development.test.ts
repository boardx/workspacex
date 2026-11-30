import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { SupportReplyCandidateInput, SupportReplyCandidateOutput } from "@repo/contracts/support-reply-candidate";

type Topic = "product-steps" | "resolution-status";
const execute = createRequire(import.meta.url)(
  resolve(process.cwd(), "../../skills/work-support-reply-candidate/draft-support-response/scripts/draft.cjs"),
) as { draft(input: unknown): unknown };
const source = { versionId: "synthetic-version", sha256: "0".repeat(64) };
const cases: { name: string; topics: Topic[]; pending: string[] }[] = [
  { name: "setup only", topics: ["product-steps"], pending: ["verified setup steps"] },
  { name: "progress only", topics: ["resolution-status"], pending: ["current status from the resolution record"] },
  { name: "both asks", topics: ["resolution-status", "product-steps"], pending: ["current status from the resolution record", "verified setup steps"] },
];

it.each(cases)("keeps the requested facts pending for $name without producing an outbound effect", ({ topics, pending }) => {
  const input = SupportReplyCandidateInput.parse({
    syntheticOnly: true, source, asks: topics.map(kind => ({ askId: kind, kind })),
  });
  const output = SupportReplyCandidateOutput.parse(execute.draft(input));
  expect(output.source).toEqual(source);
  expect(output.asks).toEqual(topics.map(askId => ({
    askId, disposition: "cannot-answer-yet", reason: "approved-source-missing",
  })));
  expect(output.factSlots).toEqual(topics.map(slotId => ({ slotId, source: "unfilled" })));
  for (const item of pending) expect(output.body).toContain(`[To confirm: ${item}.]`);
  expect(output.body).not.toMatch(/https?:\/\/|[0-9]|CASE-/);
  for (const note of output.internalNotes) expect(output.body).not.toContain(note.text);
  expect(output).toMatchObject({ status: "draft", sent: false, commitments: [], kbLinksUsed: [], needsHumanReview: true });
});

it("refuses unsupported topics and out-of-scope inputs with the actual candidate method", () => {
  expect(() => execute.draft({ syntheticOnly: false, source, asks: [{ askId: "setup", kind: "product-steps" }] }))
    .toThrow("INVALID_SYNTHETIC_SUPPORT_REPLY");
  expect(() => execute.draft({ syntheticOnly: true, source, asks: [{ askId: "billing", kind: "billing" }] }))
    .toThrow("INVALID_SYNTHETIC_SUPPORT_REPLY");
});

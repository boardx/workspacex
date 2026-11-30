import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { InboxTriageCandidateInput, InboxTriageCandidateOutput } from "../src/inbox-triage-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-inbox-triage-candidate/inbox-triage/scripts/triage.cjs";
const { triageInbox } = require(script) as { triageInbox: (input: unknown) => unknown };
const source = { sourceId: "fixture", versionId: "v1", sha256: "a".repeat(64), anchor: "metadata" };
const item = {
  itemId: "item", threadId: "thread", receivedAt: "2026-03-09T00:00:00.000Z", state: "action-requested",
  ownerRef: "owner", blockingRef: null, deadline: { kind: "known", at: "2026-03-11T00:00:00.000Z" }, source,
};
const input = {
  syntheticOnly: true, scope: { projectId: "p", inboxRef: "team", intent: "triage-declared-team-inbox" },
  asOf: "2026-03-10T00:00:00.000Z", reviewHorizonHours: 24, items: [item],
};
const run = (changes = {}) => InboxTriageCandidateOutput.parse(triageInbox(InboxTriageCandidateInput.parse({ ...input, ...changes })));

it("packs the tested inbox triage method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-inbox-triage/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/triage.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("includes the horizon boundary and surfaces overdue items even when ownership is unknown", () => {
  expect(run()).toMatchObject({
    humanReviewRequired: true, items: [{ queue: "deadline-review", deadlineState: "within-review-horizon", issues: [], source }],
  });
  expect(run({ items: [{ ...item, ownerRef: null, deadline: { ...item.deadline, at: "2026-03-09T23:59:59.999Z" } }] })).toMatchObject({
    items: [{ queue: "deadline-review", deadlineState: "overdue", issues: ["owner-unknown"] }],
  });
});

it("distinguishes unknown deadline from declared absence", () => {
  expect(run({ items: [{ ...item, deadline: { kind: "unknown" } }] })).toMatchObject({
    items: [{ queue: "needs-clarification", deadlineState: "unknown", issues: ["deadline-unknown"] }],
  });
  expect(run({ items: [{ ...item, deadline: { kind: "none-declared" } }] })).toMatchObject({
    items: [{ queue: "action-review", deadlineState: "none-declared", issues: [] }],
  });
});

it("retains dependency gaps and prevents an inconsistent reference from becoming an action", () => {
  expect(run({ items: [{ ...item, state: "waiting-for-input", deadline: { kind: "none-declared" } }] })).toMatchObject({
    items: [{ queue: "needs-clarification", issues: ["blocking-reference-unknown"] }],
  });
  expect(run({ items: [{ ...item, state: "waiting-for-input", blockingRef: "review", deadline: { kind: "none-declared" } }] })).toMatchObject({
    items: [{ queue: "waiting-review", issues: [] }],
  });
  expect(run({ items: [{ ...item, state: "reference-only" }] })).toMatchObject({
    items: [{ queue: "needs-clarification", issues: ["reference-deadline-conflict"] }],
  });
  expect(run({ items: [{ ...item, state: "reference-only", ownerRef: null, deadline: { kind: "none-declared" } }] })).toMatchObject({
    items: [{ queue: "reference-review", issues: [] }],
  });
});

it.each([
  [{ items: [item, item] }, "S150_DUPLICATE_IDENTITY"],
  [{ items: [item, { ...item, itemId: "another" }] }, "S150_DUPLICATE_IDENTITY"],
  [{ items: [{ ...item, receivedAt: "2026-03-10T00:00:00.001Z" }] }, "S150_RECEIPT_AFTER_SNAPSHOT"],
])("rejects conflicting fixture metadata (%j)", (changes, message) => {
  expect(() => run(changes)).toThrow(message);
});

it("does not accept message bodies, mail actions or claims of authority", () => {
  expect(() => run({ items: [{ ...item, body: "synthetic content" }] })).toThrow();
  expect(() => run({ mailAction: "send" })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(InboxTriageCandidateOutput.safeParse({ ...run(), exactApproval: true }).success).toBe(false);
});

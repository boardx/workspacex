import { describe, expect, it } from "vitest";
import {
  validateSurveyAnswer,
  evaluateSurveyLogic,
  interpolateSurveyPiping,
  randomizeSurveyOrder,
  diffSurveyPublication,
  resolveCollectionBatchByToken,
  type SurveyQuestionSpec,
  type SurveyLogicRule,
  type SurveyPublicationBatch,
} from "../../src/domain/survey/survey-logic-engine";

describe("Round 1 (11 issues): 31-Type Question Schema & Deterministic Answer Validation", () => {
  it("R01-01: enforces required single-choice selection within allowed options", () => {
    const q: SurveyQuestionSpec = { id: "q1", type: "single", title: "Plan", required: true, options: ["Free", "Pro", "Enterprise"] };
    expect(validateSurveyAnswer(q, "Pro").valid).toBe(true);
    expect(validateSurveyAnswer(q, "Invalid").valid).toBe(false);
    expect(validateSurveyAnswer(q, "").valid).toBe(false);
  });

  it("R01-02: enforces multi-choice minSelections and maxSelections bounds", () => {
    const q: SurveyQuestionSpec = { id: "q2", type: "multi", title: "Channels", required: true, options: ["Email", "Slack", "SMS", "Push"], minSelections: 2, maxSelections: 3 };
    expect(validateSurveyAnswer(q, ["Email"]).valid).toBe(false);
    expect(validateSurveyAnswer(q, ["Email", "Slack"]).valid).toBe(true);
    expect(validateSurveyAnswer(q, ["Email", "Slack", "SMS", "Push"]).valid).toBe(false);
  });

  it("R01-03: rejects duplicate selections in multi-choice answers", () => {
    const q: SurveyQuestionSpec = { id: "q2", type: "multi", title: "Tags", options: ["A", "B", "C"] };
    expect(validateSurveyAnswer(q, ["A", "A"]).valid).toBe(false);
  });

  it("R01-04: validates numeric & slider bounds and step increment", () => {
    const q: SurveyQuestionSpec = { id: "q3", type: "slider", title: "Budget", required: true, min: 0, max: 100, step: 10 };
    expect(validateSurveyAnswer(q, 50).valid).toBe(true);
    expect(validateSurveyAnswer(q, 55).valid).toBe(false);
    expect(validateSurveyAnswer(q, 110).valid).toBe(false);
  });

  it("R01-05: validates NPS integer range 0..10 strictly", () => {
    const q: SurveyQuestionSpec = { id: "q4", type: "nps", title: "Recommend?", required: true };
    expect(validateSurveyAnswer(q, 0).valid).toBe(true);
    expect(validateSurveyAnswer(q, 10).valid).toBe(true);
    expect(validateSurveyAnswer(q, 11).valid).toBe(false);
    expect(validateSurveyAnswer(q, 7.5).valid).toBe(false);
  });

  it("R01-06: validates email and E.164/CN phone formats", () => {
    const emailQ: SurveyQuestionSpec = { id: "q5", type: "email", title: "Work Email", required: true };
    const phoneQ: SurveyQuestionSpec = { id: "q6", type: "phone", title: "Mobile", required: true };
    expect(validateSurveyAnswer(emailQ, "alice@company.io").valid).toBe(true);
    expect(validateSurveyAnswer(emailQ, "not-an-email").valid).toBe(false);
    expect(validateSurveyAnswer(phoneQ, "+8613800138000").valid).toBe(true);
    expect(validateSurveyAnswer(phoneQ, "123").valid).toBe(false);
  });

  it("R01-07: validates constant-sum allocation sums to configured target (default 100)", () => {
    const q: SurveyQuestionSpec = { id: "q7", type: "allocation", title: "Budget Split", required: true, rows: ["R&D", "Sales", "Ops"], targetSum: 100 };
    expect(validateSurveyAnswer(q, { "R&D": 50, Sales: 30, Ops: 20 }).valid).toBe(true);
    expect(validateSurveyAnswer(q, { "R&D": 50, Sales: 30, Ops: 10 }).valid).toBe(false);
    expect(validateSurveyAnswer(q, { "R&D": -10, Sales: 60, Ops: 50 }).valid).toBe(false);
  });

  it("R01-08: validates ranking answers contain unique valid options with no duplicates", () => {
    const q: SurveyQuestionSpec = { id: "q8", type: "ranking", title: "Priority", required: true, options: ["Speed", "Price", "UX"] };
    expect(validateSurveyAnswer(q, ["UX", "Speed", "Price"]).valid).toBe(true);
    expect(validateSurveyAnswer(q, ["UX", "UX", "Price"]).valid).toBe(false);
    expect(validateSurveyAnswer(q, ["UX", "Unknown"]).valid).toBe(false);
  });

  it("R01-09: validates matrix_single requires every row answered when required=true", () => {
    const q: SurveyQuestionSpec = { id: "q9", type: "matrix_single", title: "Dimensions", required: true, rows: ["UI", "Speed"], options: ["Low", "Med", "High"] };
    expect(validateSurveyAnswer(q, { UI: "High", Speed: "Med" }).valid).toBe(true);
    expect(validateSurveyAnswer(q, { UI: "High" }).valid).toBe(false);
    expect(validateSurveyAnswer(q, { UI: "Invalid", Speed: "Med" }).valid).toBe(false);
  });

  it("R01-10: validates file upload extension allowlist and byte ceiling", () => {
    const q: SurveyQuestionSpec = { id: "q10", type: "file", title: "Attachment", required: true, allowedExtensions: ["pdf", "png"], maxBytes: 5 * 1024 * 1024 };
    expect(validateSurveyAnswer(q, [{ name: "brief.pdf", sizeBytes: 1024 }]).valid).toBe(true);
    expect(validateSurveyAnswer(q, [{ name: "payload.exe", sizeBytes: 1024 }]).valid).toBe(false);
    expect(validateSurveyAnswer(q, [{ name: "huge.pdf", sizeBytes: 10 * 1024 * 1024 }]).valid).toBe(false);
  });

  it("R01-11: allows optional questions to be empty while still rejecting malformed non-empty input", () => {
    const q: SurveyQuestionSpec = { id: "q11", type: "email", title: "Optional Email", required: false };
    expect(validateSurveyAnswer(q, "").valid).toBe(true);
    expect(validateSurveyAnswer(q, undefined).valid).toBe(true);
    expect(validateSurveyAnswer(q, "bad@@email").valid).toBe(false);
  });
});

describe("Round 2 (11 issues): Skip Logic, Display Visibility DAG & Hidden-Answer Pruning", () => {
  const questions: SurveyQuestionSpec[] = [
    { id: "q1", type: "single", title: "Role", options: ["Admin", "Member", "Guest"] },
    { id: "q2", type: "nps", title: "NPS" },
    { id: "q3", type: "open", title: "Detractor Follow-up" },
    { id: "q4", type: "open", title: "Admin Security Feedback" },
    { id: "q5", type: "single", title: "Final Step", options: ["Done"] },
  ];

  it("R02-01: evaluates show_if equals rule accurately", () => {
    const rules: SurveyLogicRule[] = [{ id: "r1", targetQuestionId: "q4", action: "show", combinator: "and", conditions: [{ questionId: "q1", operator: "equals", value: "Admin" }] }];
    expect(evaluateSurveyLogic(questions, rules, { q1: "Admin" }).visibleQuestionIds).toContain("q4");
    expect(evaluateSurveyLogic(questions, rules, { q1: "Member" }).visibleQuestionIds).not.toContain("q4");
  });

  it("R02-02: evaluates numeric lt/lte/gt/gte operators for NPS detractor branching", () => {
    const rules: SurveyLogicRule[] = [{ id: "r2", targetQuestionId: "q3", action: "show", combinator: "and", conditions: [{ questionId: "q2", operator: "lte", value: 6 }] }];
    expect(evaluateSurveyLogic(questions, rules, { q2: 5 }).visibleQuestionIds).toContain("q3");
    expect(evaluateSurveyLogic(questions, rules, { q2: 9 }).visibleQuestionIds).not.toContain("q3");
  });

  it("R02-03: supports compound AND combinator requiring all conditions true", () => {
    const rules: SurveyLogicRule[] = [{
      id: "r3", targetQuestionId: "q4", action: "show", combinator: "and",
      conditions: [
        { questionId: "q1", operator: "equals", value: "Admin" },
        { questionId: "q2", operator: "gte", value: 8 },
      ],
    }];
    expect(evaluateSurveyLogic(questions, rules, { q1: "Admin", q2: 9 }).visibleQuestionIds).toContain("q4");
    expect(evaluateSurveyLogic(questions, rules, { q1: "Admin", q2: 5 }).visibleQuestionIds).not.toContain("q4");
  });

  it("R02-04: supports compound OR combinator succeeding if any condition matches", () => {
    const rules: SurveyLogicRule[] = [{
      id: "r4", targetQuestionId: "q3", action: "show", combinator: "or",
      conditions: [
        { questionId: "q1", operator: "equals", value: "Guest" },
        { questionId: "q2", operator: "lte", value: 6 },
      ],
    }];
    expect(evaluateSurveyLogic(questions, rules, { q1: "Guest", q2: 10 }).visibleQuestionIds).toContain("q3");
    expect(evaluateSurveyLogic(questions, rules, { q1: "Member", q2: 10 }).visibleQuestionIds).not.toContain("q3");
  });

  it("R02-05: supports contains operator for multi-choice and open-text answers", () => {
    const rules: SurveyLogicRule[] = [{ id: "r5", targetQuestionId: "q4", action: "show", combinator: "and", conditions: [{ questionId: "q1", operator: "contains", value: "Adm" }] }];
    expect(evaluateSurveyLogic(questions, rules, { q1: "Admin" }).visibleQuestionIds).toContain("q4");
  });

  it("R02-06: supports skip_to forward jump skipping intermediate questions", () => {
    const rules: SurveyLogicRule[] = [{ id: "r6", sourceQuestionId: "q1", targetQuestionId: "q5", action: "skip_to", combinator: "and", conditions: [{ questionId: "q1", operator: "equals", value: "Guest" }] }];
    const res = evaluateSurveyLogic(questions, rules, { q1: "Guest" });
    expect(res.visibleQuestionIds).toEqual(["q1", "q5"]);
  });

  it("R02-07: supports terminate_survey early disqualification jump", () => {
    const rules: SurveyLogicRule[] = [{ id: "r7", sourceQuestionId: "q1", targetQuestionId: "__END__", action: "terminate", combinator: "and", conditions: [{ questionId: "q1", operator: "equals", value: "Guest" }] }];
    const res = evaluateSurveyLogic(questions, rules, { q1: "Guest" });
    expect(res.terminated).toBe(true);
    expect(res.visibleQuestionIds).toEqual(["q1"]);
  });

  it("R02-08: detects cyclic logic dependencies and reports cycle error without infinite loop", () => {
    const cyclicRules: SurveyLogicRule[] = [
      { id: "c1", targetQuestionId: "q2", action: "show", combinator: "and", conditions: [{ questionId: "q3", operator: "equals", value: "x" }] },
      { id: "c2", targetQuestionId: "q3", action: "show", combinator: "and", conditions: [{ questionId: "q2", operator: "equals", value: "y" }] },
    ];
    const res = evaluateSurveyLogic(questions, cyclicRules, {});
    expect(res.errors.some((e) => e.includes("cycle"))).toBe(true);
  });

  it("R02-09: rejects backward skip_to jump targeting an earlier question", () => {
    const badRules: SurveyLogicRule[] = [{ id: "b1", sourceQuestionId: "q4", targetQuestionId: "q1", action: "skip_to", combinator: "and", conditions: [{ questionId: "q4", operator: "not_empty" }] }];
    const res = evaluateSurveyLogic(questions, badRules, { q4: "hi" });
    expect(res.errors.some((e) => e.includes("backward"))).toBe(true);
  });

  it("R02-10: prunes stale answers belonging to hidden/skipped questions", () => {
    const rules: SurveyLogicRule[] = [{ id: "r1", targetQuestionId: "q4", action: "show", combinator: "and", conditions: [{ questionId: "q1", operator: "equals", value: "Admin" }] }];
    const res = evaluateSurveyLogic(questions, rules, { q1: "Member", q4: "old admin answer" });
    expect(res.prunedAnswers.q4).toBeUndefined();
    expect(res.prunedAnswers.q1).toBe("Member");
  });

  it("R02-11: supports hide action inverting visibility when condition matches", () => {
    const rules: SurveyLogicRule[] = [{ id: "r11", targetQuestionId: "q3", action: "hide", combinator: "and", conditions: [{ questionId: "q2", operator: "gte", value: 9 }] }];
    expect(evaluateSurveyLogic(questions, rules, { q2: 9 }).visibleQuestionIds).not.toContain("q3");
    expect(evaluateSurveyLogic(questions, rules, { q2: 7 }).visibleQuestionIds).toContain("q3");
  });
});

describe("Round 3 (11 issues): Dynamic Answer Piping, XSS Escaping & Hidden-Field Prefill", () => {
  it("R03-01: interpolates {{q1}} single-choice answer into downstream question title", () => {
    expect(interpolateSurveyPiping("Why did you choose {{q1}}?", { q1: "Pro" })).toBe("Why did you choose Pro?");
  });

  it("R03-02: formats multi-choice array answers as comma-separated list", () => {
    expect(interpolateSurveyPiping("Selected: {{q2}}", { q2: ["Slack", "Email"] })).toBe("Selected: Slack, Email");
  });

  it("R03-03: applies fallback syntax {{q1 | default:our product}} when answer missing", () => {
    expect(interpolateSurveyPiping("Rate {{q1 | default:our product}}", {})).toBe("Rate our product");
  });

  it("R03-04: escapes HTML/XSS payloads in piped respondent answers", () => {
    const rendered = interpolateSurveyPiping("Hello {{q1}}", { q1: '<script>alert("xss")</script>' });
    expect(rendered).not.toContain("<script>");
    expect(rendered).toContain("&lt;script&gt;");
  });

  it("R03-05: interpolates URL hidden fields via {{hidden.utm_source}}", () => {
    const rendered = interpolateSurveyPiping("Source: {{hidden.utm_source}}", {}, { hiddenFields: { utm_source: "newsletter" } });
    expect(rendered).toBe("Source: newsletter");
  });

  it("R03-06: prevents recursive piping injection if answer itself contains {{q2}}", () => {
    const rendered = interpolateSurveyPiping("Value: {{q1}}", { q1: "{{q2}}", q2: "SECRET" });
    expect(rendered).toBe("Value: {{q2}}");
    expect(rendered).not.toContain("SECRET");
  });

  it("R03-07: replaces missing token with empty string when no fallback specified", () => {
    expect(interpolateSurveyPiping("Note: [{{q99}}]", {})).toBe("Note: []");
  });

  it("R03-08: trims whitespace inside piping braces {{ q1 }}", () => {
    expect(interpolateSurveyPiping("Plan: {{  q1  }}", { q1: "Enterprise" })).toBe("Plan: Enterprise");
  });

  it("R03-09: handles numeric 0 answer without triggering fallback", () => {
    expect(interpolateSurveyPiping("Score: {{q2 | default:N/A}}", { q2: 0 })).toBe("Score: 0");
  });

  it("R03-10: supports CJK answers and fallback text cleanly", () => {
    expect(interpolateSurveyPiping("您对{{q1 | default:本产品}}的建议", { q1: "智能问卷" })).toBe("您对智能问卷的建议");
  });

  it("R03-11: truncates excessively long piped text (> 120 chars) with ellipsis to protect layout", () => {
    const longText = "a".repeat(200);
    const rendered = interpolateSurveyPiping("Quote: {{q1}}", { q1: longText });
    expect(rendered.length).toBeLessThanOrEqual(135);
    expect(rendered.endsWith("…")).toBe(true);
  });
});

describe("Round 4 (11 issues): Seeded Randomization & Anchor-Last Support", () => {
  const options = ["Alpha", "Beta", "Gamma", "Delta", "Other"];

  it("R04-01: produces deterministic permutation for identical seed", () => {
    const a = randomizeSurveyOrder(options, { seed: "resp-123" });
    const b = randomizeSurveyOrder(options, { seed: "resp-123" });
    expect(a.items).toEqual(b.items);
  });

  it("R04-02: produces different permutations for different respondent seeds", () => {
    const seeds = Array.from({ length: 10 }, (_, i) => randomizeSurveyOrder(options, { seed: `user-${i}` }).items.join(","));
    expect(new Set(seeds).size).toBeGreaterThan(3);
  });

  it("R04-03: preserves anchorLast option ('Other') at the final index", () => {
    for (let i = 0; i < 20; i++) {
      const res = randomizeSurveyOrder(options, { seed: `s-${i}`, anchorLast: ["Other"] });
      expect(res.items[res.items.length - 1]).toBe("Other");
    }
  });

  it("R04-04: preserves anchorFirst option at index 0", () => {
    for (let i = 0; i < 20; i++) {
      const res = randomizeSurveyOrder(options, { seed: `s-${i}`, anchorFirst: ["Alpha"] });
      expect(res.items[0]).toBe("Alpha");
    }
  });

  it("R04-05: supports both anchorFirst and anchorLast simultaneously", () => {
    const res = randomizeSurveyOrder(options, { seed: "combo-1", anchorFirst: ["Alpha"], anchorLast: ["Other"] });
    expect(res.items[0]).toBe("Alpha");
    expect(res.items[res.items.length - 1]).toBe("Other");
    expect(res.items).toHaveLength(5);
  });

  it("R04-06: never mutates caller's input array", () => {
    const copy = [...options];
    randomizeSurveyOrder(copy, { seed: "immutable-check" });
    expect(copy).toEqual(options);
  });

  it("R04-07: preserves exact element multiset (no loss, no duplication)", () => {
    const res = randomizeSurveyOrder(options, { seed: "bijection" });
    expect([...res.items].sort()).toEqual([...options].sort());
  });

  it("R04-08: emits reproducible orderToken for response audit replay", () => {
    const res = randomizeSurveyOrder(options, { seed: "audit-seed" });
    expect(res.orderToken).toMatch(/^ord_/);
  });

  it("R04-09: handles empty and single-element arrays gracefully", () => {
    expect(randomizeSurveyOrder([], { seed: "x" }).items).toEqual([]);
    expect(randomizeSurveyOrder(["Only"], { seed: "x" }).items).toEqual(["Only"]);
  });

  it("R04-10: keeps original order when enabled=false", () => {
    const res = randomizeSurveyOrder(options, { seed: "s-1", enabled: false });
    expect(res.items).toEqual(options);
  });

  it("R04-11: randomizes question blocks while keeping intra-block order intact", () => {
    const blocks = [["q1", "q2"], ["q3", "q4"], ["q5", "q6"]];
    const res = randomizeSurveyOrder(blocks, { seed: "block-seed" });
    expect(res.items.every((b) => b.length === 2)).toBe(true);
    expect(res.items.flat().sort()).toEqual(["q1", "q2", "q3", "q4", "q5", "q6"]);
  });
});

describe("Round 5 (11 issues): Immutable Publication Snapshot, Batch Resolution & Schema Diff", () => {
  const v1: SurveyQuestionSpec[] = [
    { id: "q1", type: "single", title: "Plan", required: true, options: ["Free", "Pro"] },
    { id: "q2", type: "nps", title: "NPS", required: true },
  ];

  it("R05-01: detects no breaking changes when only question title wording is polished", () => {
    const v2: SurveyQuestionSpec[] = [
      { id: "q1", type: "single", title: "Current Plan?", required: true, options: ["Free", "Pro"] },
      { id: "q2", type: "nps", title: "NPS", required: true },
    ];
    const diff = diffSurveyPublication(v1, v2);
    expect(diff.breaking).toBe(false);
    expect(diff.nonBreakingChanges).toHaveLength(1);
  });

  it("R05-02: flags breaking change when a published question is deleted", () => {
    const diff = diffSurveyPublication(v1, [v1[0]!]);
    expect(diff.breaking).toBe(true);
    expect(diff.breakingReasons.some((r) => r.includes("removed"))).toBe(true);
  });

  it("R05-03: flags breaking change when a question type mutates (single -> multi)", () => {
    const v2: SurveyQuestionSpec[] = [{ ...v1[0]!, type: "multi" }, v1[1]!];
    const diff = diffSurveyPublication(v1, v2);
    expect(diff.breaking).toBe(true);
    expect(diff.breakingReasons.some((r) => r.includes("type"))).toBe(true);
  });

  it("R05-04: flags breaking change when an existing option is removed", () => {
    const v2: SurveyQuestionSpec[] = [{ ...v1[0]!, options: ["Pro"] }, v1[1]!];
    const diff = diffSurveyPublication(v1, v2);
    expect(diff.breaking).toBe(true);
  });

  it("R05-05: treats adding a new option or optional question as non-breaking", () => {
    const v2: SurveyQuestionSpec[] = [
      { ...v1[0]!, options: ["Free", "Pro", "Enterprise"] },
      v1[1]!,
      { id: "q3", type: "open", title: "Notes", required: false },
    ];
    const diff = diffSurveyPublication(v1, v2);
    expect(diff.breaking).toBe(false);
    expect(diff.requiresNewBatch).toBe(false);
  });

  it("R05-06: flags adding a newly required question as breaking requiring new batch", () => {
    const v2: SurveyQuestionSpec[] = [...v1, { id: "q3", type: "open", title: "Must answer", required: true }];
    const diff = diffSurveyPublication(v1, v2);
    expect(diff.breaking).toBe(true);
    expect(diff.requiresNewBatch).toBe(true);
  });

  it("R05-07: resolves active publication token to active batch", () => {
    const batches: SurveyPublicationBatch[] = [
      { batchId: "b1", version: 1, token: "tok_v1", status: "closed", snapshot: v1 },
      { batchId: "b2", version: 2, token: "tok_v2", status: "active", snapshot: v1 },
    ];
    const res = resolveCollectionBatchByToken(batches, "tok_v2");
    expect(res.status).toBe("active");
    expect(res.batch?.batchId).toBe("b2");
  });

  it("R05-08: returns 'closed' (NOT 'not_found') for superseded closed token", () => {
    const batches: SurveyPublicationBatch[] = [
      { batchId: "b1", version: 1, token: "tok_v1", status: "closed", snapshot: v1 },
      { batchId: "b2", version: 2, token: "tok_v2", status: "active", snapshot: v1 },
    ];
    const res = resolveCollectionBatchByToken(batches, "tok_v1");
    expect(res.status).toBe("closed");
    expect(res.batch?.batchId).toBe("b1");
  });

  it("R05-09: returns 'not_found' for unknown public token", () => {
    const res = resolveCollectionBatchByToken([], "tok_ghost");
    expect(res.status).toBe("not_found");
  });

  it("R05-10: returns 'paused' when batch is temporarily paused", () => {
    const batches: SurveyPublicationBatch[] = [{ batchId: "b1", version: 1, token: "tok_p", status: "paused", snapshot: v1 }];
    expect(resolveCollectionBatchByToken(batches, "tok_p").status).toBe("paused");
  });

  it("R05-11: computes stable schema fingerprint hash for identical snapshots", () => {
    const d1 = diffSurveyPublication(v1, v1);
    expect(d1.previousHash).toBe(d1.nextHash);
    expect(d1.nextHash).toMatch(/^[a-f0-9]{16}$/);
  });
});

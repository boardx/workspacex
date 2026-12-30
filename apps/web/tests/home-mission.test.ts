import { describe, expect, it } from "vitest";
import {
  defaults,
  applyLayout,
  brief,
  choices,
  emptyMission,
  handOver,
  level,
  nextAction,
  prepareReview,
  recordContribution,
} from "@/components/home/spatial/mission";

describe("spatial home collaboration", () => {
  const empty = emptyMission();
  const decision = recordContribution(empty, "decision", "缩短轮架进深");
  const ready = recordContribution(decision, "evidence", "只在转角停顿");
  it("isolates personal choices from team defaults, including rendering preferences", () => {
    const config = applyLayout(defaults, "personal", {
      ...defaults.personal,
      preset: 2,
      lowPower: true,
      showGame: false,
    });
    expect(config.team).toEqual(defaults.team);
    expect(defaults.personal.preset).toBe(1);
    expect(config.personal).toMatchObject({ preset: 2, quiet: true, lowPower: true, showGame: false });
  });
  it("allows meeting before chat but requires both facts before review", () => {
    expect(nextAction(decision)).toBe("chat");
    expect(prepareReview(decision, "pair", 6)).toBeNull();
    expect(prepareReview(recordContribution(empty, "evidence", "访谈"), "human", 0)).toBeNull();
    expect(handOver(ready, "陈默")).toBe(ready);
    expect(nextAction(ready)).toBe("ai");
  });
  it("does not reward or charge again for reviewing the same material", () => {
    const result = prepareReview(ready, "pair", 2)!;
    expect(result.left).toBe(0);
    expect(prepareReview(result.mission, "pair", 4)).toBeNull();
    expect(nextAction(result.mission)).toBe("assign");
    const finished = handOver(result.mission, choices(0)[1]!);
    expect(nextAction(finished)).toBe("complete");
    expect(recordContribution(finished, "decision", ready.decision)).toBe(finished);
    expect(level(finished)).toBe(4);
    for (const field of ["evidence", "decision"] as const) {
      const changed = recordContribution(finished, field, "新材料");
      expect(changed).toMatchObject({ assignee: "", analysis: "" });
      expect(level(changed)).toBe(2);
    }
  });
  it("offers a single pass or a human review when resources run out", () => {
    expect(prepareReview(ready, "pair", 1)).toBeNull();
    expect(prepareReview(ready, "single", 1)?.left).toBe(0);
    expect(prepareReview(ready, "single", 0)).toBeNull();
    const checked = prepareReview({ ...ready, messages: ["未采纳的细节"] }, "human", 0)!;
    expect(checked.left).toBe(0);
    const record = brief(0, handOver(checked.mission, "陈默"));
    expect(record).toContain("陈默");
    expect(record).toContain(ready.evidence);
    expect(record).not.toMatch(/未采纳的细节|整理 AI|复核 AI/);
  });
});

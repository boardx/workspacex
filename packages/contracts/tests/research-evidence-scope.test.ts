import { describe, expect, it } from "vitest";
import { researchReferenceIsIndex, researchYearSignal, researchYearWindow } from "../src/research-evidence-scope";

describe("research evidence dates and source locators", () => {
  const brief = { topic: "Research 2023-2024", goal: "使用2024至2025年公开材料", timeRange: "" };
  it("respects confirmed dates before dates in the goal or title", () => {
    expect(researchYearWindow(brief)).toEqual([2024, 2025]);
    expect(researchYearWindow({ ...brief, timeRange: "2023年" })).toEqual([2023, 2023]);
    expect(researchYearWindow({ ...brief, timeRange: "2023 to 2022" })).toBeNull();
    expect(researchYearWindow({ ...brief, timeRange: "近三年" })).toBeNull();
  });
  it("never treats quantities, IDs or a retrieval time as publication data", () => {
    const years = researchYearWindow(brief);
    expect(researchYearSignal("2026 神仙湖", years)).toBe("checkDate");
    expect(researchYearSignal("GB 2026, 2026 units", years, "quote")).toBe("unknown");
    expect(researchYearSignal("原帖发布于2024年12月", years, "quote")).toBe("inRange");
    expect(researchYearSignal("During 2022, the city expanded", years, "quote")).toBe("checkDate");
    expect(researchYearSignal("2026-11-02", null)).toBe("unknown");
  });
  it("flags site roots and newspaper editions without manufacturing an article link", () => {
    expect(researchReferenceIsIndex("https://example.org/")).toBe(true);
    expect(researchReferenceIsIndex("https://example.org/newspaper?date=2025.11.06")).toBe(true);
    expect(researchReferenceIsIndex("https://example.org/newspaper?id=84")).toBe(false);
    expect(researchReferenceIsIndex("https://example.org/stories/42")).toBe(false);
    expect(researchReferenceIsIndex("legacy")).toBe(false);
  });
});

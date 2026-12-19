import { describe, expect, it } from "vitest";
import { consultingIoBoard as CIB } from "../src/index.js";

describe("consulting-io-board contracts", () => {
  it("standardizes 6 simplified I/O templates with 4 output slots each and disables AI in TPL-06", () => {
    expect(CIB.STANDARD_IO_TEMPLATES).toHaveLength(6);
    for (const tpl of CIB.STANDARD_IO_TEMPLATES) {
      expect(tpl.inputSlots.length).toBeGreaterThanOrEqual(2);
      expect(tpl.outputSlots).toHaveLength(4);
    }
    const tpl06 = CIB.STANDARD_IO_TEMPLATES.find((t) => t.templateId === "TPL-06");
    expect(tpl06?.aiPermitted).toBe(false);
    const aiEnabled = CIB.STANDARD_IO_TEMPLATES.filter((t) => t.templateId !== "TPL-06");
    expect(aiEnabled.every((t) => t.aiPermitted)).toBe(true);
  });

  it("covers all 11 industry sectors S00-S10 with distinct AI-native wedge vs AI-theater trap and non-AI baseline checks", () => {
    expect(CIB.CONSULTING_SECTOR_CATALOG).toHaveLength(11);
    const codes = CIB.CONSULTING_SECTOR_CATALOG.map((s) => s.code);
    expect(codes).toEqual([
      "S00",
      "S01",
      "S02",
      "S03",
      "S04",
      "S05",
      "S06",
      "S07",
      "S08",
      "S09",
      "S10",
    ]);
    for (const sector of CIB.CONSULTING_SECTOR_CATALOG) {
      const validated = CIB.SectorBriefSpec.parse(sector);
      expect(validated.aiNativeWedge.zh.length).toBeGreaterThan(8);
      expect(validated.aiNativeWedge.en.length).toBeGreaterThan(8);
      expect(validated.aiTheaterTrap.zh).not.toBe(validated.aiNativeWedge.zh);
      expect(validated.aiTheaterTrap.en).not.toBe(validated.aiNativeWedge.en);
      expect(validated.nonAiFirstCheck.zh.length).toBeGreaterThan(8);
      expect(validated.nonAiFirstCheck.en.length).toBeGreaterThan(8);
    }
    expect(Object.keys(CIB.operations)).toEqual([
      "getWorkbench",
      "bootstrapWorkbench",
      "upsertSticky",
      "interactSticky",
      "aiCoCreateStickies",
      "decideHandoff",
      "syncToWhiteboard",
    ]);
    const parsed = CIB.BootstrapConsultingBoardIn.parse({
      clientName: "Cloud Isle Hotel",
      sectorCode: "S01",
      scopePreset: "full_transformation",
    });
    expect(parsed.seedStarterStickies).toBe(true);
  });
});

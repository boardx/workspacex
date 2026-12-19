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

  it("covers all 11 industry sectors S00-S10 and validates operations", () => {
    expect(CIB.CONSULTING_SECTOR_CATALOG).toHaveLength(11);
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

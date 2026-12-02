import { describe, expect, it } from "vitest";
import { AIDT_SHEET_CODES, defaultAidtSheetTemplate } from "../src/aidt-sheet-templates";
import { SectionDef } from "../src/canvas";

describe("AIDT workbook templates", () => {
  it("covers all ten worksheets with editable, non-overlapping canvas sections", () => {
    expect(AIDT_SHEET_CODES).toHaveLength(10);
    for (const code of AIDT_SHEET_CODES) {
      const template = defaultAidtSheetTemplate(code);
      const keys = new Set(), cells = new Set();
      for (const field of template.sections) {
        expect(SectionDef.safeParse(field).success).toBe(true);
        expect(field.key).toBeTruthy();
        expect(keys.has(field.key)).toBe(false);
        keys.add(field.key);
        expect(field.content).toBeUndefined();
        const { col, row, w, h } = field.layout!;
        for (let x = col; x < col + w; x++) for (let y = row; y < row + h; y++) {
          expect(x).toBeLessThanOrEqual(template.gridCols);
          expect(y).toBeLessThanOrEqual(template.gridRows);
          const cell = x + "," + y;
          expect(cells.has(cell)).toBe(false);
          cells.add(cell);
        }
      }
      expect(cells.size).toBe(template.gridRows * template.gridCols);
    }
    const wall = defaultAidtSheetTemplate("3-1");
    expect(wall.size).toBe("A1");
    const sections = wall.sections.filter(s => s.type === "便利贴列表");
    expect(sections).toHaveLength(6);
    for (const section of sections) expect(section.layout).toMatchObject({ cols: 3, max: 6 });
  });
});

import { describe, expect, it } from "vitest";
import { layoutTemplate, modelTemplate, partsSchema, uiPlanSchema } from "@/lib/aidt/prototype-plans";

describe("web prototype templates", () => {
  it("uses controls and colors as design instructions and retains sections when restyling", () => {
    const plan = uiPlanSchema.parse(layoutTemplate("设计一个培训预约小程序，课程安排、选择日期、预约确认，蓝色", false));
    expect(plan).toMatchObject({ title: "培训预约小程序", layout: "mobile", accent: "#2862bf", cta: "确认预约" });
    expect(plan.sections.map(s => s.title)).toEqual(["课程安排", "选择日期", "预约确认"]);
    expect(layoutTemplate("改成绿色网页", false, plan)).toMatchObject({
      ...plan, layout: "desktop", accent: "#148162",
    });
    expect(layoutTemplate("Course dashboard, Progress, Today", true)).toMatchObject({
      layout: "desktop", cta: "Start learning", sections: [{ title: "Progress" }, { title: "Today" }],
    });
  });

  it("builds different meshes and iterates the selected version without mutating its parts", () => {
    const lamp = partsSchema.parse(modelTemplate("a desk lamp"));
    expect(lamp.some(part => part.shape === "cone")).toBe(true);
    const chair = partsSchema.parse(modelTemplate("蓝色椅子"));
    expect(chair).toHaveLength(6);
    const second = partsSchema.parse(modelTemplate("改成红色，加高", chair));
    expect(second[0]?.color).toBe("#c24048");
    expect(second[0]?.size[1]).toBeGreaterThan(chair[0]!.size[1]);
    expect(chair[0]?.color).toBe("#2862bf");
    expect(chair[1]).toMatchObject({ shape: "cylinder", color: second[1]?.color });
  });

  it("allows only bounded geometry, plain structured labels and hex colors", () => {
    const part = modelTemplate("cube")[0]!;
    for (const patch of [{ script: "code" }, { color: "url(x)" }, { size: [0, 0, 0] },
      { position: [0, Infinity, 0] }, { shape: "external" }]) {
      expect(partsSchema.safeParse([{ ...part, ...patch }]).success).toBe(false);
    }
    expect(partsSchema.safeParse(Array(49).fill(part)).success).toBe(false);
    expect(uiPlanSchema.safeParse({ ...layoutTemplate("form", true), url: "remote" }).success).toBe(false);
  });
});

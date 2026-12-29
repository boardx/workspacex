import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { researchCover } from "@/components/research-studio/research-cover";

describe("research card illustrations", () => {
  it.each([
    ["江西赣南脐橙", "Navel oranges", "citrus"],
    ["新能源汽车购车决策研究", "Electric vehicles", "ev"],
    ["东南亚跨境电商市场趋势", "Southeast Asia", "southeast-asia"],
    ["新型储能产业发展与应用", "Wind power", "energy"],
    ["生成式 AI 在金融服务中的应用", "Financial services", "finance"],
    ["城市周边露营消费洞察", "Camping", "camping"],
  ])("uses a local cover for %s, preferring the title to tags", (title, tag, subject) => {
    const cover = researchCover(title, ["金融"], "one");
    expect(cover.src).toBe(`/research/${subject}.webp`);
    expect(existsSync(`public${cover.src}`)).toBe(true);
    expect(researchCover("User interviews", [tag], "two")).toEqual(cover);
  });

  it("keeps unrelated studies on stable local landscapes after renaming", () => {
    const covers = new Set<string>();
    for (const id of ["study-1", "study-2", "study-3"]) {
      const cover = researchCover("未命名研究", [], id);
      expect(cover.src).toMatch(/^\/research\/\w+\.svg$/);
      expect(existsSync(`public${cover.src}`)).toBe(true);
      expect(researchCover("Developer tools", ["行业研究"], id)).toEqual(cover);
      covers.add(cover.src);
    }
    expect(covers.size).toBeGreaterThan(1);
  });
});

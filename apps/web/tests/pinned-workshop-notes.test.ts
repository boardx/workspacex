import { describe, expect, it } from "vitest";
import { pinnedWorkshopNotes } from "../components/project/delivery/pinned-workshop-notes";

describe("pinned workshop notes", () => {
  const sections = ["待验证", "下一步"];
  it("puts each explicitly separated idea or question on its own note", () => {
    const input = "## 待验证\n- 政策在哪里？谁有权限？\n- 保留政策版本；记录复核耗时\n## 下一步\n- 补采 20 条工单";
    expect(pinnedWorkshopNotes(input, sections)).toEqual(new Map([
      ["待验证", ["政策在哪里？", "谁有权限？", "保留政策版本", "记录复核耗时"]],
      ["下一步", ["补采 20 条工单"]],
    ]));
  });
  it("reads numbered notes and explicit separators without splitting decimal points", () => {
    const input = "## 待验证\n1. 首次解决率会上升吗？｜复购率会上升吗？\n2. Set v1.2 as baseline. Check handoff.";
    expect(pinnedWorkshopNotes(input, sections)?.get("待验证")).toEqual([
      "首次解决率会上升吗？", "复购率会上升吗？", "Set v1.2 as baseline.", "Check handoff.",
    ]);
  });
  it("leaves long prose and overflow in the linked original", () => {
    expect(pinnedWorkshopNotes("## 待验证\n原文正文。", sections)).toBeNull();
    expect(pinnedWorkshopNotes("## 待验证\n- " + "问？".repeat(7), sections)).toBeNull();
  });
});

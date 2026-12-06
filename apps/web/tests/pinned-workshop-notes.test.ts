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
  it("leaves long prose and overflow in the linked original", () => {
    expect(pinnedWorkshopNotes("## 待验证\n原文正文。", sections)).toBeNull();
    expect(pinnedWorkshopNotes("## 待验证\n- " + "问？".repeat(7), sections)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { isAidtArtifactConfirmation } from "../features/aidt/lib/aidt-guide-confirmation";

describe("explicit artifact confirmation through conversation", () => {
  it.each(["问题方向卡", "发现卡", "用户画像", "HMW", "点子描述单", "原型展示板", "测试迭代记录", "小组研究报告"])("accepts explicit confirmation for %s", output => {
    expect(isAidtArtifactConfirmation(`确认生成${output}`, output)).toBe(true);
    expect(isAidtArtifactConfirmation(`请确认并生成${output}。`, output)).toBe(true);
    expect(isAidtArtifactConfirmation("确认", output)).toBe(true);
  });
  it("accepts familiar names for the currently reviewed observation and HMW output", () => {
    expect(isAidtArtifactConfirmation("确认生成发现卡", "观察发现卡")).toBe(true);
    expect(isAidtArtifactConfirmation("确认生成HMW", "HMW 问题卡")).toBe(true);
    expect(isAidtArtifactConfirmation("确认生成HMW问题卡", "HMW 问题卡")).toBe(true);
  });
  it.each(["不要确认", "确认之前我想修改", "怎么确认？", "确认生成发现卡", "确认生成用户画像并修改标题"])("does not mistake %s for confirming a report", text => {
    expect(isAidtArtifactConfirmation(text, "小组研究报告")).toBe(false);
  });
});

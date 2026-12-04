// @vitest-environment jsdom
import React from "react";
import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { WorkshopFacilitator } from "../features/aidt/components/aidt-workshop-facilitator";

it("opens with readable tasks and speaks each new step after opt-in", () => {
  const speak = vi.fn();
  const cancel = vi.fn();
  vi.stubGlobal("speechSynthesis", { speak, cancel });
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
  const view = render(<WorkshopFacilitator stage={1} />);
  try {
    expect(view.getByText("现场任务")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "收起任务说明" }));
    expect(view.getByText("现场任务")).not.toBeVisible();
    fireEvent.click(view.getByRole("button", { name: "展开任务说明" }));
    expect(view.getByText("现场任务")).toBeVisible();
    expect(speak).not.toHaveBeenCalled();
    fireEvent.click(view.getByText("开启语音引导"));
    for (let stage = 1; stage <= 7; stage++) {
      view.rerender(<WorkshopFacilitator stage={stage} />);
      expect(speak.mock.lastCall?.[0].text).toContain(`第${stage}步`);
    }
    fireEvent.click(view.getByText("重播本步引导"));
    expect(speak).toHaveBeenCalledTimes(8);
    expect(speak.mock.lastCall?.[0].text).toContain("预期产出");
    fireEvent.click(view.getByText("停止本次播报"));
    expect(view.getByText("本次播报已停止。")).toBeTruthy();
    expect(sessionStorage.getItem("aidt-spoken-intro")).toBe("on");
    fireEvent.click(view.getByText("关闭语音引导"));
    expect(cancel).toHaveBeenCalled();
    view.rerender(<WorkshopFacilitator stage={1} />);
    expect(speak).toHaveBeenCalledTimes(8);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});

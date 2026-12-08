// @vitest-environment jsdom
import React from "react";
import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { WorkshopFacilitator } from "../features/aidt/components/aidt-workshop-facilitator";

it("opens with readable tasks and speaks each new step unless switched off", () => {
  const speak = vi.fn();
  const cancel = vi.fn();
  vi.stubGlobal("speechSynthesis", { speak, cancel });
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
  const view = render(<WorkshopFacilitator stage={1} />);
  try {
    expect(view.getByText("桌面白板动作")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "收起任务说明" }));
    expect(view.getByText("桌面白板动作")).not.toBeVisible();
    fireEvent.click(view.getByRole("button", { name: "展开任务说明" }));
    expect(view.getByText("桌面白板动作")).toBeVisible();
    expect(speak).toHaveBeenCalledTimes(1);
    fireEvent.click(view.getByText("重播本步引导"));
    expect(speak).toHaveBeenCalledTimes(2);
    expect(sessionStorage.getItem("aidt-spoken-intro")).toBeNull();
    expect(view.getByText("自动开场：开")).toBeVisible();
    for (let stage = 1; stage <= 7; stage++) {
      view.rerender(<WorkshopFacilitator stage={stage} />);
      expect(speak.mock.lastCall?.[0].text).toContain(["便利贴", "采访", "典型用户", "八格", "草图", "田字格", "报告引用"][stage - 1]);
    }
    fireEvent.click(view.getByText("重播本步引导"));
    expect(speak).toHaveBeenCalledTimes(9);
    expect(speak.mock.lastCall?.[0].text).toContain("核对报告");
    fireEvent.click(view.getByText("静音打断"));
    expect(view.getByText("本次播报已停止。")).toBeTruthy();
    expect(sessionStorage.getItem("aidt-spoken-intro")).toBeNull();
    fireEvent.click(view.getByText("自动开场：开"));
    expect(sessionStorage.getItem("aidt-spoken-intro")).toBe("off");
    expect(cancel).toHaveBeenCalled();
    view.rerender(<WorkshopFacilitator stage={1} />);
    expect(speak).toHaveBeenCalledTimes(9);
  } finally {
    view.unmount();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
});

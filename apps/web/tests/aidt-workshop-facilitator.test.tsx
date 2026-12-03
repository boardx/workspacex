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
    expect(speak).not.toHaveBeenCalled();
    fireEvent.click(view.getByText("开启语音引导"));
    for (let stage = 1; stage <= 7; stage++) {
      view.rerender(<WorkshopFacilitator stage={stage} />);
      expect(speak.mock.lastCall?.[0].text).toContain(`第${stage}步`);
    }
    fireEvent.click(view.getByText("重播本步引导"));
    expect(speak).toHaveBeenCalledTimes(8);
    fireEvent.click(view.getByText("关闭播报"));
    expect(cancel).toHaveBeenCalled();
    view.rerender(<WorkshopFacilitator stage={1} />);
    expect(speak).toHaveBeenCalledTimes(8);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
  }
});

// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkshopFacilitator } from "../features/aidt/components/aidt-workshop-facilitator";

const speak = vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined);
const pause = vi.fn();

beforeEach(() => {
  vi.stubGlobal("Audio", class {
    constructor(public src: string) {}
    onplaying?: () => void;
    play() { this.onplaying?.(); return speak(this.src); }
    pause = pause;
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  sessionStorage.removeItem("aidt-spoken-intro");
});

it("keeps the task readable and all seven stages silent by default, including after manual replay", () => {
  const view = render(<WorkshopFacilitator stage={1} />);
  expect(view.getByText("自动开场：关")).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(view.getByRole("button", { name: "收起" }));
  expect(view.getByText(/📌 桌面白板动作/)).not.toBeVisible();
  fireEvent.click(view.getByRole("button", { name: "展开" }));
  expect(view.getByText(/📌 桌面白板动作/)).toBeVisible();
  for (let stage = 2; stage <= 7; stage++) view.rerender(<WorkshopFacilitator stage={stage} />);
  expect(speak).not.toHaveBeenCalled();
  fireEvent.click(view.getByText("重播本步引导"));
  expect(speak).toHaveBeenCalledWith("/aidt/voice/step-07.wav");
  view.rerender(<WorkshopFacilitator stage={1} />);
  expect(pause).toHaveBeenCalledOnce();
  expect(speak).toHaveBeenCalledOnce();
  expect(sessionStorage.getItem("aidt-spoken-intro")).toBeNull();
});

it("honors explicit opt-in across steps and remounts until switched off", () => {
  const first = render(<WorkshopFacilitator stage={1} />);
  fireEvent.click(first.getByText("自动开场：关"));
  expect(sessionStorage.getItem("aidt-spoken-intro")).toBe("on");
  expect(speak).toHaveBeenCalledWith("/aidt/voice/step-01.wav");
  first.unmount();
  const view = render(<WorkshopFacilitator stage={2} />);
  expect(speak).toHaveBeenLastCalledWith("/aidt/voice/step-02.wav");
  fireEvent.click(view.getByText("静音打断"));
  expect(view.getByText("本次播报已停止。")).toBeVisible();
  for (let stage = 3; stage <= 7; stage++) {
    view.rerender(<WorkshopFacilitator stage={stage} />);
    expect(speak).toHaveBeenLastCalledWith(`/aidt/voice/step-0${stage}.wav`);
  }
  fireEvent.click(view.getByText("自动开场：开"));
  expect(sessionStorage.getItem("aidt-spoken-intro")).toBe("off");
  view.rerender(<WorkshopFacilitator stage={4} />);
  expect(speak).toHaveBeenCalledTimes(7);
});

it("keeps manual replay available when session storage is inaccessible", () => {
  vi.stubGlobal("sessionStorage", { getItem() { throw new DOMException("Blocked", "SecurityError"); } });
  const view = render(<WorkshopFacilitator stage={5} />);
  view.rerender(<WorkshopFacilitator stage={6} />);
  expect(speak).not.toHaveBeenCalled();
  fireEvent.click(view.getByText("重播本步引导"));
  expect(speak).toHaveBeenCalledOnce();
  expect(speak).toHaveBeenCalledWith("/aidt/voice/step-06.wav");
});

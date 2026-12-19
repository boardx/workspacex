import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { GuidedResearchLive } from "@/components/research-studio/guided-research-live";
import { executeResearchRuntime, getResearchRuntime } from "@/lib/guided-research-api";
import { runtimeFixture } from "../guided-runtime-fixture";

vi.mock("@/lib/guided-research-api", () => ({
  getResearchRuntime: vi.fn(),
  executeResearchRuntime: vi.fn(),
}));
beforeEach(() => vi.resetAllMocks());

async function openReport(completed = true) {
  const state = { ...runtimeFixture("report"), completed };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  await screen.findByTestId("research-report");
  return state;
}

it("opens the published title card back on the report after closing the sources view", async () => {
  const state = await openReport();
  const card = screen.getByRole("button", { name: /在线查看/ });
  expect(card).toHaveTextContent(state.report!.title);
  expect(card).not.toHaveTextContent(state.brief.topic);
  fireEvent.click(screen.getByTestId("canvas-contents"));
  fireEvent.click(screen.getByRole("button", { name: /资料 · 1/ }));
  const report = screen.getByTestId("research-report");
  expect(report).not.toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "关闭研究面板" }));
  expect(card).toHaveAttribute("aria-expanded", "false");
  expect(card).toHaveFocus();
  fireEvent.click(card);
  expect(card).toHaveAttribute("aria-expanded", "true");
  expect(report).toBeVisible();
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("offers editable follow-ups only after completion and preserves an existing question", async () => {
  await openReport();
  const launcher = screen.getByRole("button", { name: "AI 助手" });
  fireEvent.click(launcher);
  expect(launcher).toHaveAttribute("aria-expanded", "true");
  const panel = screen.getByTestId("guided-research-six-step-assistant");
  expect(launcher).toHaveAttribute("aria-controls", panel.id);
  const assistant = within(panel);
  expect(assistant.queryByText("当前：研究报告")).not.toBeInTheDocument();
  expect(assistant.queryByRole("button", { name: "确认当前报告，完成研究" })).not.toBeInTheDocument();
  expect(assistant.getByRole("button", { name: "总结报告的主要结论" })).toBeEnabled();
  expect(assistant.getByRole("button", { name: "精简执行摘要" })).toBeEnabled();
  const input = assistant.getByRole("textbox", { name: "研究对话" });
  fireEvent.change(input, { target: { value: "请聚焦欧洲准入政策。" } });
  fireEvent.click(assistant.getByRole("button", { name: "哪些结论还缺少证据？" }));
  expect(input).toHaveValue("请聚焦欧洲准入政策。\n哪些结论还缺少证据？");
  expect(input).toHaveFocus();
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("retains the confirmation prompt for a report awaiting completion", async () => {
  await openReport(false);
  fireEvent.click(screen.getByRole("button", { name: "AI 助手" }));
  expect(screen.getByRole("button", { name: "确认当前报告，完成研究" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "哪些结论还缺少证据？" })).not.toBeInTheDocument();
});

it("suppresses auto-repeat on a sendable draft and submits a single report message on a fresh Enter", async () => {
  const state = await openReport();
  vi.mocked(executeResearchRuntime).mockResolvedValue({ ...state, version: state.version + 1 });
  const input = screen.getByRole("textbox", { name: "研究对话" });
  fireEvent.change(input, { target: { value: "政策依据是什么？" } });
  expect(fireEvent.keyDown(input, { key: "Enter", repeat: true })).toBe(false);
  expect(executeResearchRuntime).not.toHaveBeenCalled();
  expect(input).toHaveValue("政策依据是什么？");
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(input).toBeEnabled());
  expect(executeResearchRuntime).toHaveBeenCalledTimes(1);
  expect(vi.mocked(executeResearchRuntime).mock.calls[0]![0]).toMatchObject({
    node: "report", action: "message", message: "政策依据是什么？",
  });
  expect(input).toHaveValue("");
});

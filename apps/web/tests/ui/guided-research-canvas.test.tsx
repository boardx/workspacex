import * as React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { GuidedResearchLive } from "@/components/research-studio/guided-research-live";
import { executeResearchRuntime, getResearchRuntime } from "@/lib/guided-research-api";
import { runtimeFixture } from "../guided-runtime-fixture";

vi.mock("@/lib/guided-research-api", () => ({
  getResearchRuntime: vi.fn(),
  executeResearchRuntime: vi.fn(),
}));
beforeEach(() => vi.resetAllMocks());

async function mountReport() {
  const state = { ...runtimeFixture("report"), completed: true };
  vi.mocked(getResearchRuntime).mockResolvedValue(state);
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  await screen.findByTestId("canvas-contents");
}

it("switches menus and dismisses them without starting a new run", async () => {
  await mountReport();
  fireEvent.click(screen.getByTestId("canvas-contents"));
  expect(screen.getByRole("button", { name: "研究动态" })).toBeVisible();
  fireEvent.click(screen.getByTestId("canvas-share"));
  expect(screen.getByTestId("canvas-contents")).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("button", { name: "复制内容" })).toBeVisible();
  fireEvent.keyDown(screen.getByTestId("canvas-share"), { key: "Escape" });
  expect(screen.getByTestId("canvas-share")).toHaveAttribute("aria-expanded", "false");
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("opens a quiz from the saved report without changing it", async () => {
  await mountReport();
  fireEvent.click(screen.getByTestId("canvas-create"));
  fireEvent.click(screen.getByRole("button", { name: "测验" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent("测验");
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("filters the report directory and clears the query before dismissing", async () => {
  await mountReport();
  fireEvent.click(screen.getByTestId("canvas-contents"));
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "unlikely-term-098" } });
  expect(screen.getByText("暂无匹配章节")).toBeVisible();
  fireEvent.keyDown(search, { key: "Escape" });
  expect(search).toHaveValue("");
  expect(screen.getByTestId("canvas-contents")).toHaveAttribute("aria-expanded", "true");
});

it("stages a custom request for review without executing it", async () => {
  await mountReport();
  fireEvent.click(screen.getByTestId("canvas-create"));
  const input = screen.getByLabelText("描述你的需求");
  const insert = screen.getByRole("button", { name: "填入对话" });
  expect(insert).toBeDisabled();
  fireEvent.change(input, { target: { value: "  总结风险  " } });
  fireEvent.click(insert);
  expect(screen.getByTestId("research-skill-input")).toHaveValue("总结风险");
  expect(input).toHaveValue("");
  expect(executeResearchRuntime).not.toHaveBeenCalled();
});

it("finds nested report headings and scopes a previous failure to the last action", async () => {
  const state = runtimeFixture("report");
  state.report!.sections[0]!.body = "## 市场分析\n\n### 东南亚出口潜力评估\n\n有来源支持的结论";
  vi.mocked(getResearchRuntime).mockResolvedValue({ ...state, completed: true, errorCode: "RESEARCH_WORKFLOW_UNAVAILABLE" });
  render(<GuidedResearchLive sessionId={state.sessionId} onBack={vi.fn()} />);
  fireEvent.click(await screen.findByTestId("canvas-contents"));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "东南亚" } });
  expect(screen.getByRole("button", { name: "东南亚出口潜力评估" })).toBeVisible();
  expect(screen.getByText(/报告已保留，可继续阅读/)).toBeVisible();
});

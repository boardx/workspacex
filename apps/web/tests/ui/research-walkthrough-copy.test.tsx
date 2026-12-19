import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ResearchCanvasTools } from "@/components/research-studio/research-canvas-tools";
import type { ReportDocument } from "@/lib/research-report-document";

const report: ReportDocument = {
  title: "产区调研",
  summary: "供给趋稳[2](#research-reference-2)，销量增长[2](#research-reference-2)。",
  introduction: "参考[原文](https://example.org/intro)。",
  sections: [
    { sectionId: "a", title: "供给", body: "## 供给\n\n产量数据[1](#research-citation-1)。" },
    { sectionId: "b", title: "销量", body: "销量\n---\n\n`[1](#research-reference-1)`\n\n```md\n[2](#research-citation-2)\n```" },
  ],
  conclusion: "建议核实库存[1](#research-reference-1)。",
  references: [
    { number: 1, title: "产量", url: "https://example.org/production" },
    { number: 2, title: "销量", url: "https://example.org/sales" },
  ],
};

const summary = "供给趋稳[2]，销量增长[2]。";
const sales = "[2] 销量 https://example.org/sales";
const originalUrl = location.href;
const originalState = history.state;

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(originalState, "", originalUrl);
});

function openShare(document = report) {
  const writeText = vi.fn<Clipboard["writeText"]>().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
  render(<ResearchCanvasTools report={document} files={null} view="output" views={[]} select={vi.fn()} prompt={vi.fn()} />);
  const trigger = screen.getByRole("button", { name: "分享和导出" });
  fireEvent.click(trigger);
  return { trigger, writeText };
}

it("copies only sources cited in the summary, once each and with original numbering", async () => {
  const { writeText } = openShare();
  fireEvent.click(screen.getByRole("button", { name: "复制摘要" }));
  expect(await screen.findByText("已复制摘要")).toBeVisible();
  expect(writeText).toHaveBeenCalledWith([summary, "参考来源", sales].join("\n\n"));
});

it("does not attach a bibliography for citation examples in code", async () => {
  const example = "示例 `[1](#research-reference-1)`\n\n~~~md\n[2](#research-citation-2)\n~~~";
  const { writeText } = openShare({ ...report, summary: example });
  fireEvent.click(screen.getByRole("button", { name: "复制摘要" }));
  await screen.findByText("已复制摘要");
  expect(writeText).toHaveBeenCalledWith(example);
});

it("copies numbered chapters once and strips local citation links only outside code", async () => {
  const { writeText } = openShare();
  fireEvent.click(screen.getByRole("button", { name: "复制内容" }));
  expect(await screen.findByText("已复制报告全文")).toBeVisible();
  expect(writeText).toHaveBeenCalledWith([
    "产区调研", "摘要", summary,
    "研究范围与方法", "参考[原文](https://example.org/intro)。",
    "1. 供给", "产量数据[1]。",
    "2. 销量", "`[1](#research-reference-1)`", "```md\n[2](#research-citation-2)\n```",
    "结论与建议", "建议核实库存[1]。",
    "参考来源", "[1] 产量 https://example.org/production\n" + sales,
  ].join("\n\n"));
});

it.each([
  ["?tab=notes&projectId=p%2F1%26a#research-reference-1", "?projectId=p%2F1%26a"],
  ["?tab=notes#research-reference-1", ""],
])("shares only report and project context from %s", async (query, expected) => {
  const path = "/research/grs-live/report";
  history.replaceState({}, "", path + query);
  const { writeText } = openShare();
  fireEvent.click(screen.getByRole("button", { name: "复制报告链接" }));
  await screen.findByText("已复制报告链接");
  expect(writeText).toHaveBeenCalledWith(location.origin + path + expected);
});

it("offers the attempted text for manual copy and returns focus to sharing after Escape", async () => {
  const { trigger, writeText } = openShare();
  writeText.mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
  fireEvent.click(screen.getByRole("button", { name: "复制摘要" }));
  const dialog = await screen.findByRole("dialog");
  const input = within(dialog).getByRole("textbox");
  expect(input).toHaveAttribute("readonly");
  expect(input).toHaveValue([summary, "参考来源", sales].join("\n\n"));
  expect(screen.queryByText("已复制摘要")).not.toBeInTheDocument();
  fireEvent.keyDown(input, { key: "Escape" });
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(dialog).not.toBeInTheDocument();
});

it("leaves multi-backtick examples and incomplete fenced blocks intact", async () => {
  const sample = "Inline ``a ` [2](#research-reference-2)``\n\n~~~md\n[1](#research-citation-1)";
  const { writeText } = openShare({ ...report, summary: sample });
  fireEvent.click(screen.getByRole("button", { name: "复制摘要" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(sample));
});

import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Material } from "@/components/research-studio/research-material";
import type { ReportDocument } from "@/lib/research-report-document";

const report: ReportDocument = {
  title: "赣南脐橙产业研究",
  summary: "产地与供应链",
  sections: [
    { sectionId: "origin", title: "产地", body: "## 产地\n\n赣南" },
    { sectionId: "delivery", title: "供应链", body: "分级包装运输" },
  ],
  references: [],
};

function button(name: string | RegExp) {
  return screen.getByRole("button", { name });
}

it("uses visible Markdown length and total chapter length for each share, even when ranked", () => {
  const sections = [
    { sectionId: "origin", title: "产地", body: "## 产地\n\n橙[1](#research-reference-1)" },
    { sectionId: "delivery", title: "供应链", body: "**分级**包装运输" },
  ];
  render(<Material report={{ ...report, sections }} format="chart" />);
  expect(screen.getByText("章节篇幅（字符数） · 8")).toBeVisible();
  expect(screen.getByText("2 · 25.0%")).toBeVisible();
  expect(screen.getByText("6 · 75.0%")).toBeVisible();
  const origin = screen.getByRole("meter", { name: "产地" });
  const delivery = screen.getByRole("meter", { name: "供应链" });
  expect(origin).toHaveAttribute("value", "2");
  expect(delivery).toHaveAttribute("value", "6");
  for (const meter of [origin, delivery]) expect(meter).toHaveAttribute("max", "8");
  fireEvent.click(button("按篇幅从长到短"));
  expect(screen.getAllByRole("meter")).toEqual([delivery, origin]);
  expect(button("恢复章节顺序")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(button("恢复章节顺序"));
  expect(screen.getAllByRole("meter")).toEqual([origin, delivery]);
});

it("shows zero percent for a chapter with no text after removing its duplicate heading", () => {
  const sections = [{ sectionId: "blank", title: "产地", body: "## 产地" }];
  render(<Material report={{ ...report, sections }} format="chart" />);
  expect(screen.getByText("0 · 0.0%")).toBeVisible();
  expect(screen.getByRole("meter", { name: "产地" })).toHaveAttribute("value", "0");
});

it("counts distinct answered questions independently of score, skipped pages and corrections", () => {
  render(<Material report={report} format="quiz" />);
  const progress = screen.getByRole("progressbar", { name: "已答" });
  expect(progress).toHaveAttribute("max", "2");
  fireEvent.click(button("下一页"));
  expect(progress).toHaveAttribute("value", "0");
  expect(screen.queryByRole("button", { name: "查看答案" })).not.toBeInTheDocument();
  fireEvent.click(button(/^[A-Z]\. 产地$/));
  expect(screen.getByText(/已答 1 \/ 2 · 答对 0 \/ 2/)).toBeVisible();
  expect(progress).toHaveAttribute("value", "1");
  fireEvent.click(button("查看答案"));
  expect(button("收起答案")).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("供应链")).toBeVisible();
  fireEvent.click(button("收起答案"));
  expect(screen.queryByText("供应链")).not.toBeInTheDocument();
  fireEvent.click(button(/^[A-Z]\. 供应链$/));
  expect(button(/^[A-Z]\. 产地$/)).toHaveAttribute("aria-pressed", "false");
  expect(button(/^[A-Z]\. 供应链$/)).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText(/已答 1 \/ 2 · 答对 1 \/ 2/)).toBeVisible();
  fireEvent.click(button("上一页"));
  fireEvent.click(button(/^[A-Z]\. 产地$/));
  expect(progress).toHaveAttribute("value", "2");
  expect(screen.getByText(/已答 2 \/ 2 · 答对 2 \/ 2/)).toBeVisible();
  fireEvent.click(button("下一页"));
  fireEvent.click(button("查看答案"));
  fireEvent.click(button("重新开始"));
  expect(button("上一页")).toBeDisabled();
  expect(progress).toHaveAttribute("value", "0");
  expect(screen.getByText(/已答 0 \/ 2 · 答对 0 \/ 2/)).toBeVisible();
  expect(screen.queryByText("供应链")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "查看答案" })).not.toBeInTheDocument();
});

it("flips a card both ways and resets the selected chapter, face and text size", () => {
  render(<Material report={report} format="cards" />);
  const contents = screen.getByRole("combobox", { name: "目录" });
  expect(button("翻面查看内容")).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(button("翻面查看内容"));
  expect(button("收起")).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("赣南")).toBeVisible();
  fireEvent.click(button("收起"));
  expect(screen.queryByText("赣南")).not.toBeInTheDocument();
  fireEvent.click(button("翻面查看内容"));
  fireEvent.change(contents, { target: { value: "1" } });
  expect(screen.getByRole("heading", { name: "供应链" })).toBeVisible();
  expect(screen.queryByText("分级包装运输")).not.toBeInTheDocument();
  fireEvent.click(button("翻面查看内容"));
  fireEvent.click(button("大字模式"));
  expect(button("大字模式")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(button("重新开始"));
  expect(contents).toHaveDisplayValue("1. 产地");
  expect(button("翻面查看内容")).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(button("翻面查看内容"));
  expect(button("大字模式")).toHaveAttribute("aria-pressed", "false");
});

it.each(["cards", "slides"] as const)("preserves native select keys and page shortcuts in %s", (format) => {
  render(<Material report={report} format={format} />);
  const contents = screen.getByRole("combobox", { name: "目录" });
  const progress = screen.getByRole("progressbar", { name: "阅读进度" });
  contents.focus();
  expect(fireEvent.keyDown(contents, { key: "ArrowRight" })).toBe(true);
  expect(contents).toHaveDisplayValue("1. 产地");
  const restart = button("重新开始");
  restart.focus();
  fireEvent.keyDown(restart, { key: "ArrowRight", altKey: true });
  expect(progress).toHaveAttribute("value", "1");
  fireEvent.keyDown(restart, { key: "ArrowRight" });
  expect(contents).toHaveDisplayValue("2. 供应链");
  expect(progress).toHaveAttribute("value", "2");
  contents.focus();
  expect(fireEvent.keyDown(contents, { key: "ArrowLeft" })).toBe(true);
  expect(contents).toHaveDisplayValue("2. 供应链");
  restart.focus();
  fireEvent.keyDown(restart, { key: "ArrowLeft" });
  expect(progress).toHaveAttribute("value", "1");
});

it("keeps a single readable quiz passage without leaking the chapter number or source markup", () => {
  const body = "## 产地\n\n**果园**位于赣南[1](#research-reference-1)。\n\n## 小节\n\n果园位于赣南。";
  const sections = [{ ...report.sections[0]!, body }, report.sections[1]!];
  const { container } = render(<Material report={{ ...report, sections }} format="quiz" />);
  expect(container.querySelector("blockquote")?.textContent).toBe("果园位于赣南。");
  expect(container.querySelector("strong")).toHaveTextContent("果园");
  expect(button(/^[A-Z]\. 产地$/)).toBeVisible();
  expect(sections[0]!.body).toBe(body);
});

it("returns to skipped questions, clears a revealed answer after a correction and respects navigation keys", () => {
  render(<Material report={report} format="quiz" />);
  const restart = button("重新开始");
  fireEvent.keyDown(restart, { key: "End", isComposing: true });
  expect(button("上一页")).toBeDisabled();
  fireEvent.keyDown(restart, { key: "End" });
  const first = button(/^[A-Z]\. 产地$/);
  fireEvent.click(first);
  expect(first).toHaveAttribute("data-result", "wrong");
  fireEvent.click(button("查看答案"));
  fireEvent.click(button(/^[A-Z]\. 供应链$/));
  expect(button("查看答案")).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(button("下一道未答题"));
  expect(button("上一页")).toBeDisabled();
  fireEvent.click(first);
  expect(first).toHaveAttribute("data-result", "right");
  expect(screen.queryByRole("button", { name: "下一道未答题" })).toBeNull();
  fireEvent.keyDown(restart, { key: "End" });
  fireEvent.keyDown(restart, { key: "Home" });
  expect(button("上一页")).toBeDisabled();
});

it("continues lettering after Z for long plans", () => {
  const sections = Array.from({ length: 30 }, (_, index) => ({
    sectionId: String(index), title: "Topic " + index, body: "Question " + index,
  }));
  render(<Material report={{ ...report, sections }} format="quiz" />);
  expect(button(/^AA\. Topic/)).toBeVisible();
  expect(button(/^AD\. Topic/)).toBeVisible();
});

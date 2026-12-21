import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createSurveyQuestion, type SurveyResponse } from "@repo/contracts/survey";
import * as markdown from "@/lib/survey/response-markdown";
import { LiveResponseList } from "@/components/survey/live/response-list";
import { I18nProvider } from "@/lib/i18n/provider";

const rows = Array.from({ length: 48 }, (_, index): SurveyResponse => ({
  id: "row-" + (index + 1), quality: index === 1 ? "review" : "normal", analysis: "included",
  submittedAt: "2026-12-01T12:00:00Z", durationSeconds: index, answers: [], role: "", companySize: "",
}));
function show(count = 48, locale: "zh-CN" | "en" = "zh-CN") {
  render(
    <I18nProvider initialLocale={locale}>
      <LiveResponseList responses={rows.slice(0, count)} questions={[createSurveyQuestion("short", "q", 1)]}
        onAnalysis={vi.fn()} onReview={vi.fn()} busy={false} />
    </I18nProvider>,
  );
}
const button = (name: string) => screen.getByRole("button", { name });
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const view = (index: number) => fireEvent.click(screen.getAllByRole("button", { name: "查看完整答卷" })[index]!);
const details = () => screen.getByRole("region", { name: "答卷详情" });

it("clears only the response query and returns focus without dropping status and duration filters", () => {
  show(5);
  fireEvent.click(button("有效 4"));
  fireEvent.click(button("筛选与排序"));
  change("最长用时（秒）", "3");
  change("搜索答卷", "row-3");
  expect(screen.getByText("1–1 / 1")).toBeVisible();
  fireEvent.click(button("清除搜索"));
  expect(screen.getByLabelText("搜索答卷")).toHaveFocus();
  expect(screen.getByLabelText("搜索答卷")).toHaveValue("");
  expect(button("有效 4")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("1–3 / 3")).toBeVisible();
  expect(screen.queryByLabelText("选择答卷 row-2")).toBeNull();
  expect(screen.queryByLabelText("选择答卷 row-5")).toBeNull();
});

it("keeps the original first visible row on screen when changing page size", () => {
  show();
  change("跳至页码", "4");
  fireEvent.click(button("跳转"));
  expect(screen.getByText("31–40 / 48")).toBeVisible();
  change("每页条数", "25");
  expect(screen.getByText("26–48 / 48")).toBeVisible();
  expect(screen.getByLabelText("选择答卷 row-31")).toBeVisible();
});

it("includes the localized duration under the timestamp for narrow layouts, including zero seconds", () => {
  show(1, "en");
  const duration = screen.getByText("Duration 0 s");
  expect(duration).toHaveClass("block", "sm:hidden");
  expect(duration.previousElementSibling).toHaveAttribute("datetime", rows[0]!.submittedAt);
});

it("follows the filtered order across pages and restores the details heading with each arrow", () => {
  show(12);
  fireEvent.click(button("有效 11"));
  view(9);
  const title = screen.getByRole("heading", { name: "答卷详情" });
  expect(title).toHaveFocus();
  expect(details()).toHaveTextContent("row-11 ·");
  fireEvent.keyDown(title, { key: "ArrowRight" });
  expect(screen.getByText("11–11 / 11")).toBeVisible();
  expect(details()).toHaveTextContent("row-12 ·");
  expect(title).toHaveFocus();
  expect(fireEvent.keyDown(title, { key: "ArrowRight" })).toBe(true);
  fireEvent.keyDown(title, { key: "ArrowLeft" });
  expect(screen.getByText("1–10 / 11")).toBeVisible();
  expect(details()).toHaveTextContent("row-11 ·");
});

it("leaves text editing, shortcuts, composition and unsaved reasons untouched", () => {
  show(2);
  view(0);
  const title = screen.getByRole("heading", { name: "答卷详情" });
  for (const extra of [{ altKey: true }, { ctrlKey: true }, { shiftKey: true }, { metaKey: true }, { isComposing: true }, { repeat: true }]) {
    expect(fireEvent.keyDown(title, { key: "ArrowRight", ...extra })).toBe(true);
  }
  for (const field of ["在答卷内查找题目", "排除分析原因"]) {
    expect(fireEvent.keyDown(screen.getByLabelText(field), { key: "ArrowRight" })).toBe(true);
  }
  change("排除分析原因", "需复核");
  expect(fireEvent.keyDown(title, { key: "ArrowRight" })).toBe(true);
  expect(details()).toHaveTextContent("row-1 ·");
  expect(screen.getByLabelText("排除分析原因")).toHaveValue("需复核");
});

it("recovers from an empty review queue and restores the complete export scope", () => {
  show(1);
  fireEvent.click(button("待复核 0"));
  expect(screen.getByText("没有符合条件的答卷。")).toBeVisible();
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(button("清除全部条件"));
  expect(screen.getByLabelText("搜索答卷")).toHaveFocus();
  expect(screen.getByLabelText("选择答卷 row-1")).toBeVisible();
  expect(button("导出 CSV")).toBeEnabled();
});

it("continues to announce a Markdown export failure after filtering the table to no matches", async () => {
  const exporter = vi.spyOn(markdown, "surveyResponseMarkdown").mockRejectedValueOnce(new Error("Download failed"));
  try {
    show(1);
    fireEvent.click(button("导出 Markdown"));
    fireEvent.click(button("待复核 0"));
    await waitFor(() => expect(screen.getByRole("alert")).toBeVisible());
    expect(screen.queryByRole("table")).toBeNull();
  } finally {
    exporter.mockRestore();
  }
});

import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BulkLabels } from "@/components/survey/live/choice-edit-tools";
import { labelLimits, unnumber } from "@/components/survey/live/question-choice-edit";
import { I18nProvider } from "@/lib/i18n/provider";

function setup(existing = ["销售", "研发"]) {
  const apply = vi.fn();
  const form = (labels: string[]) => <BulkLabels kind="choices" existing={labels} onApply={apply} />;
  const { rerender } = render(form(existing));
  fireEvent.click(screen.getByText("批量粘贴选项"));
  const input = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "批量选项，每行一个" });
  return {
    apply, input, refresh: (labels: string[]) => rerender(form(labels)),
    change: (value: string) => fireEvent.change(input, { target: { value } }),
    toggle: () => fireEvent.click(screen.getByLabelText("仅追加新选项")),
  };
}

it("carries a paste once and keeps separate drafts, including an explicitly cleared append draft", () => {
  const { input, change, toggle, apply, refresh } = setup();
  change("销售\n运营");
  toggle();
  expect(input).toHaveValue("销售\n运营");
  fireEvent.click(screen.getByText("清空草稿"));
  toggle();
  expect(input).toHaveValue("销售\n运营");
  toggle();
  expect(input).toHaveValue("");
  change("财务");
  toggle();
  expect(input).toHaveValue("销售\n运营");
  toggle();
  expect(input).toHaveValue("财务");
  fireEvent.click(screen.getByText("应用选项"));
  expect(apply).toHaveBeenCalledWith(["财务"], true);
  refresh(["销售", "研发", "财务"]);
  expect(input).toHaveValue("");
  toggle();
  expect(input).toHaveValue("销售\n运营");
  expect(input).toHaveAccessibleDescription(/原选项已更改/);
  expect(screen.getByText("应用选项")).toBeDisabled();
});

it("counts only new entries and jumps to the first overflow in the original paste", () => {
  const limit = labelLimits.choices.count!;
  const { input, toggle, change } = setup(Array.from({ length: limit - 1 }, (_, i) => String(i)));
  toggle();
  expect(input).toHaveAccessibleDescription(/剩余 1 项/);
  change("0\n\n乙\n乙\n丙\n丁");
  expect(input).toHaveAccessibleDescription(/剩余 0 项.*第 5 行超出项数上限/);
  fireEvent.click(screen.getByText("第 5 行超出项数上限"));
  expect(input).toHaveFocus();
  expect(input.value.slice(input.selectionStart, input.selectionEnd)).toBe("丙");
  expect(screen.getByText("应用选项")).toBeDisabled();
});

it("cleans consecutive numbers and bullets without changing values, years or decimal prices", () => {
  expect(unnumber("１．Ａ\n２．Ｂ")).toBe("Ａ\nＢ");
  expect(unnumber("（１）甲\n（２）乙")).toBe("甲\n乙");
  expect(unnumber("• 2022\n• 1.50")).toBe("2022\n1.50");
  expect(unnumber("- 甲\n- 乙")).toBe("甲\n乙");
  for (const text of ["-1\n-2", "１．５０\n２．００", "2023. 第一\n2024. 第二", "１、甲\n３、乙", "• 甲\n2. 乙"]) {
    expect(unnumber(text)).toBeUndefined();
  }
});

it("explains no changes and empty lines, and distinguishes reorder from addition or removal", () => {
  const { input, change } = setup();
  expect(input).toHaveAccessibleDescription(/选项没有变化/);
  change(" \n ");
  expect(input).toHaveAccessibleDescription(/每行一项/);
  expect(input).toHaveAttribute("aria-invalid", "true");
  change("研发\n销售");
  expect(screen.getByText("仅调整选项顺序")).toBeVisible();
  change("销售\n研发\n市场");
  fireEvent.click(screen.getByText("新增 1 项 · 移除 0 项"));
  expect(screen.getByText("市场")).toBeVisible();
  change("销售\n市场");
  expect(screen.getByText("新增 1 项 · 移除 1 项")).toBeVisible();
  expect(screen.getByText("研发")).toBeVisible();
});

it("exposes an English capacity hint in append-only fields", () => {
  render(<I18nProvider initialLocale="en"><BulkLabels kind="fields" existing={["Name"]} onApply={vi.fn()} /></I18nProvider>);
  fireEvent.click(screen.getByText(/bulk/i));
  expect(screen.getByRole("textbox")).toHaveAccessibleDescription(/remaining.*one item per line/);
});

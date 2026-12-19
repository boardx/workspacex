import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QuestionLibrary } from "@/components/survey/live/question-library";
import { I18nProvider } from "@/lib/i18n/provider";

afterEach(() => { vi.restoreAllMocks(); });

function openLibrary(locale: "zh-CN" | "en" = "zh-CN") {
  const onInsert = vi.fn();
  const onOpenChange = vi.fn();
  render(<I18nProvider initialLocale={locale}>
    <QuestionLibrary open disabled={false} used={new Set(["multi"] as const)}
      onInsert={onInsert} onOpenChange={onOpenChange} onCloseFocus={vi.fn()} />
  </I18nProvider>);
  return {
    onInsert, onOpenChange,
    input: screen.getByTestId("kind-search"),
    filter: screen.getByTestId("kind-filter"),
  };
}

it("shows where the query matches without losing the search or inserting prematurely", () => {
  const { input, filter, onInsert } = openLibrary();
  expect(input).toHaveAccessibleDescription("用方向键选择题型");
  expect(screen.getByTestId("add-kind-multi")).toHaveTextContent("已用");
  expect(screen.getByTestId("add-kind-single")).not.toHaveTextContent("已用");
  fireEvent.change(filter, { target: { value: "Matrices" } });
  fireEvent.change(input, { target: { value: "支付宝" } });
  fireEvent.click(screen.getByRole("button", { name: "跨分类查看匹配项（1）" }));
  expect(filter).toHaveValue("");
  expect(input).toHaveValue("支付宝");
  expect(input).toHaveFocus();
  expect(input).toHaveAccessibleDescription("按回车插入");
  expect(onInsert).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onInsert).toHaveBeenCalledWith("payment");
});

it("does not promise cross-category results for an unknown term", () => {
  const { input, filter } = openLibrary("en");
  fireEvent.change(filter, { target: { value: "used" } });
  fireEvent.change(input, { target: { value: "unknown-type-107" } });
  expect(screen.queryByRole("button", { name: /Show matches/ })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "View all types" })).toBeVisible();
  fireEvent.change(input, { target: { value: "人民币" } });
  expect(screen.getByRole("button", { name: "Show matches in all categories (1)" })).toBeVisible();
});

it("resets the term, then the category, then closes without intercepting composing or repeated keys", () => {
  const { input, filter, onOpenChange, onInsert } = openLibrary();
  fireEvent.change(filter, { target: { value: "used" } });
  fireEvent.change(input, { target: { value: "多选" } });
  fireEvent.keyDown(input, { key: "Escape", isComposing: true });
  fireEvent.keyDown(input, { key: "Escape", repeat: true });
  expect(input).toHaveValue("多选");
  fireEvent.keyDown(input, { key: "Escape" });
  expect(input).toHaveValue("");
  expect(filter).toHaveValue("used");
  fireEvent.keyDown(input, { key: "Escape" });
  expect(filter).toHaveValue("");
  expect(onOpenChange).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onInsert).not.toHaveBeenCalled();
});

it("keeps the same column across categories and uses the nearest item on a partial row", () => {
  openLibrary();
  const buttons = screen.getAllByTestId(/^add-kind-/);
  // Four columns for the first two groups, then a single filtered result.
  buttons.forEach((button, i) => {
    const row = i < 8 ? Math.floor(i / 4) : i - 6;
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      width: 100, top: row * 65, left: (i < 8 ? i % 4 : 0) * 110,
    } as DOMRect);
  });
  fireEvent.keyDown(buttons[2]!, { key: "ArrowDown" });
  expect(buttons[6]).toHaveFocus();
  fireEvent.keyDown(buttons[6]!, { key: "ArrowUp" });
  expect(buttons[2]).toHaveFocus();
  fireEvent.keyDown(buttons[6]!, { key: "ArrowDown" });
  expect(buttons[8]).toHaveFocus();
});

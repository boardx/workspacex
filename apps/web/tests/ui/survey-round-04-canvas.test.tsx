import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createSurveyQuestion, type SurveyWorkflowQuestion as Question } from "@repo/contracts/survey-question-types";
import { SurveyDraftInputSchema } from "@repo/contracts/survey-runtime";
import { SurveyQuestionEditor } from "@/components/survey/live/question-editor";
import { SurveyQuestionSettings } from "@/components/survey/live/question-settings";
import { BulkLabels } from "@/components/survey/live/choice-edit-tools";
import { labelLimits, unnumber } from "@/components/survey/live/question-choice-edit";
import { I18nProvider } from "@/lib/i18n/provider";

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const choices = (): Question => ({
  ...createSurveyQuestion("single", "1", 1),
  title: "渠道", options: ["到店", "电商", "团购"], config: { optionIds: ["shop", "web", "group"] },
});

function setup(initial: Question, studio = false) {
  const changed = vi.fn<(q: Question) => void>();
  function Host() {
    const [item, setItem] = React.useState(initial);
    const update = (next: Question) => { setItem(next); changed(next); };
    return studio
      ? <SurveyQuestionEditor studioLayout questions={[item]} onChange={next => update(next[0]!)} />
      : <SurveyQuestionSettings question={item} questions={[item]} onChange={update} />;
  }
  render(<Host />);
  return () => changed.mock.lastCall![0];
}

it("undoes a full inline revision and scopes history keys to the editor outside native input fields", () => {
  const latest = setup(choices(), true);
  click("编辑第 1 题：渠道");
  const input = screen.getByRole("textbox", { name: "问题内容" });
  change(input, "渠道 A");
  change(input, "渠道 ABC");
  fireEvent.keyDown(input, { key: "z", metaKey: true });
  expect(latest().title).toBe("渠道 ABC");
  fireEvent.keyDown(input, { key: "Enter" });
  const action = button("试填问卷");
  fireEvent.keyDown(action, { key: "z", metaKey: true });
  expect(latest().title).toBe("渠道");
  expect(button("撤销最近修改")).toBeDisabled();
  fireEvent.keyDown(action, { key: "Z", ctrlKey: true, shiftKey: true });
  expect(latest().title).toBe("渠道 ABC");
  fireEvent.keyDown(action, { key: "z", ctrlKey: true });
  fireEvent.keyDown(action, { key: "y", ctrlKey: true });
  expect(latest().title).toBe("渠道 ABC");
});

it("blocks over-capacity insertion in the overview without disabling edits", () => {
  const limit = SurveyDraftInputSchema.shape.questions._def.maxLength!.value;
  const questions = Array.from({ length: limit }, (_, i) => createSurveyQuestion("description", String(i), i + 1));
  const { container } = render(<SurveyQuestionEditor questions={questions} overviewFirst onChange={vi.fn()} />);
  expect(container.querySelector('[role="status"]')).toHaveTextContent(String(limit));
  const buttons = container.querySelectorAll("button");
  expect(buttons[0]).toBeDisabled();
  expect(buttons[1]).toBeEnabled();
});

it("moves focus to a newly added option and preserves metadata on quick moves", () => {
  const q = choices();
  q.config!.jumpTo = [{ optionId: "web", targetId: "next" }];
  const latest = setup(q);
  click("添加选项");
  expect(screen.getByLabelText("选项 4")).toHaveFocus();
  fireEvent.click(screen.getByText("调整选项顺序"));
  change(screen.getByLabelText("待移动的选项"), "2");
  click("置底");
  expect(latest().options.at(-1)).toBe("电商");
  expect(screen.getByLabelText("待移动的选项")).toHaveValue("4");
  click("置顶");
  expect(latest().config?.optionIds?.[0]).toBe("web");
  expect(latest().config?.jumpTo).toEqual(q.config!.jumpTo);
});

it.each(["matrix_single", "multiple_text"] as const)("edits %s requirements and adds unique names", type => {
  const question = createSurveyQuestion(type, "1", 1);
  const rows = type === "matrix_single";
  const key = rows ? "rows" : "fields";
  const name = rows ? "矩阵行" : "字段";
  question.config![key] = [{ id: "a", label: "服务" }, { id: "b", label: "交付" }];
  const latest = setup(question);
  click("全部选填");
  expect(latest().config?.[key]?.map(item => item.required)).toEqual([false, false]);
  click("全部必填");
  expect(latest().config?.[key]?.map(item => item.id)).toEqual(["a", "b"]);
  click("添加" + name);
  click("添加" + name);
  const added = screen.getByLabelText(name + " 4") as HTMLInputElement;
  expect(added).toHaveFocus();
  expect(added.value).toBe("新" + name + " 2");
  expect(added.selectionStart).toBe(0);
  expect(added.selectionEnd).toBe(added.value.length);
});

it("restores add once a full choice list has room again", () => {
  const q = choices();
  q.options = Array.from({ length: labelLimits.choices.count! }, (_, i) => "项 " + i);
  q.config = { optionIds: q.options.map((_, i) => String(i)) };
  setup(q);
  const add = screen.getByText("添加选项");
  expect(add).toBeDisabled();
  fireEvent.click(screen.getByLabelText("删除选项 1"));
  expect(add).toBeEnabled();
});

it("locates duplicate and oversized lines and guards no-op applications", () => {
  const apply = vi.fn();
  render(<BulkLabels kind="choices" existing={["到店", "电商"]} onApply={apply} />);
  fireEvent.click(screen.getByText("批量粘贴选项"));
  expect(button("应用选项")).toBeDisabled();
  const input = screen.getByLabelText("批量选项，每行一个") as HTMLTextAreaElement;
  change(input, "团购\n到店\n团购");
  click("第 3 行与第 1 行重复");
  expect(input.selectionStart).toBe(6);
  expect(input.selectionEnd).toBe(8);
  fireEvent.click(screen.getByLabelText("仅追加新选项"));
  click("第 2 行与已有内容重复");
  expect(input.selectionStart).toBe(3);
  const limit = labelLimits.choices.length!;
  change(input, "团购\n" + "a".repeat(limit + 1));
  click(`第 2 行超过 ${limit} 字符`);
  expect(input.selectionEnd).toBe(4 + limit);
  expect(button("应用选项")).toBeDisabled();
  expect(apply).not.toHaveBeenCalled();
});

it("strips explicit list numbers or splits spreadsheet cells only on request, then previews replacement", () => {
  const apply = vi.fn();
  render(<I18nProvider initialLocale="en"><BulkLabels kind="choices" existing={["Store", "Online"]} onApply={apply} /></I18nProvider>);
  fireEvent.click(screen.getByText("Paste options in bulk"));
  const input = screen.getByLabelText("Bulk options, one per line");
  change(input, "1. Store\n2. Group buy");
  click("Strip numbering");
  expect(input).toHaveValue("Store\nGroup buy");
  expect(screen.getByText("1 added · 1 removed")).toBeVisible();
  change(input, "Store\tGroup buy");
  click("Split cells");
  expect(apply).not.toHaveBeenCalled();
  click("Apply options");
  expect(apply).toHaveBeenCalledWith(["Store", "Group buy"], false);
  expect(unnumber("1.50\n2.00")).toBeUndefined();
  expect(unnumber("1、好\n2、很好")).toBe("好\n很好");
});

it("warns about dependencies of each deleted option before applying", () => {
  const q = choices();
  q.type = "image_multi";
  Object.assign(q.config!, {
    images: { web: { url: "https://example.com/shop.jpg", alt: "电商" } },
    exclusiveOptionIds: ["web"], jumpTo: [{ optionId: "web", targetId: "next" }],
  });
  setup(q, true);
  fireEvent.click(screen.getByText("编辑题目内容"));
  click("删除选项 2");
  const dialog = screen.getByRole("alertdialog");
  expect(within(dialog).getByRole("listitem")).toHaveTextContent("配图 · 互斥 · 跳转");
});

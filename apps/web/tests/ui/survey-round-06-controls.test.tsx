import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { createSurveyQuestion, type SurveyAnswerValue, type SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";
import { SurveyQuestionRenderer } from "@/components/survey/live/question-renderer";
import { QuestionMaterial } from "@/components/survey/live/question-material";

function Form({ question, initial, errors }: {
  question: SurveyWorkflowQuestion; initial?: SurveyAnswerValue; errors?: string[];
}) {
  const [value, setValue] = useState(initial);
  return <SurveyQuestionRenderer participant question={question} value={value} onChange={setValue} errors={errors} />;
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const change = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const options = ["选项甲", "选项乙", "选项丙"];
const ids = ["a", "b", "c"];

it("keeps legacy selections visible, counts normalized matches, and lets Escape leave a filter", () => {
  const labels = Array.from({ length: 12 }, (_, index) => `Team ${index}`);
  const question = { ...createSurveyQuestion("multi", "q", 1), options: labels,
    config: { optionIds: labels.map((_, index) => `v${index}`) } };
  render(<Form question={question} initial={["Team 2"]} />);
  const search = screen.getByRole("searchbox");
  search.focus();
  change(search, " Ｔｅａｍ　 １０ ");
  expect(screen.getByRole("status")).toHaveTextContent("匹配 1 项");
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  const selected = screen.getByRole("checkbox", { name: "Team 2" });
  expect(selected).toBeChecked();
  fireEvent.click(selected);
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  fireEvent.keyDown(search, { key: "Escape", isComposing: true });
  expect(search).not.toHaveValue("");
  fireEvent.keyDown(search, { key: "Escape" });
  expect(search).toHaveFocus();
  expect(search).toHaveValue("");
  expect(screen.getAllByRole("checkbox")).toHaveLength(12);
});

it("clears one optional matrix row without deleting a required row", () => {
  const question = { ...createSurveyQuestion("matrix_single", "matrix", 1), options, config: { optionIds: ids,
    rows: [{ id: "r1", label: "服务", required: true }, { id: "r2", label: "物流", required: false }] } };
  render(<Form question={question} initial={{ r1: "a", r2: "c" }} />);
  expect(screen.queryByRole("button", { name: "清除此行，服务" })).toBeNull();
  click("清除此行，物流");
  expect(document.getElementById("answer-matrix-r2")).toHaveFocus();
  expect(screen.getAllByRole("radio", { checked: true })).toHaveLength(1);
  expect(screen.getAllByRole("radio", { checked: true })[0]).toHaveAccessibleName("选项甲");
});

it("announces unset and numeric slider values with units and exposes endpoints", () => {
  const question = { ...createSurveyQuestion("slider", "slider", 1), config: { min: 2, max: 10, unit: "kg" } };
  render(<Form question={question} />);
  const slider = screen.getByRole("slider");
  expect(slider.getAttribute("aria-valuetext")).not.toEqual("2kg");
  expect(screen.getByText("2kg")).toBeVisible();
  expect(screen.getByText("10kg")).toBeVisible();
  change(slider, "5");
  expect(slider).toHaveAttribute("aria-valuetext", "5kg");
});

it("moves a ranking to either end, respects nested controls, and restores the displayed order", () => {
  const question = { ...createSurveyQuestion("ranking", "rank", 1), options, config: { optionIds: ids } };
  render(<Form question={question} />);
  const rows = () => screen.getAllByRole("listitem");
  const middle = rows()[1]!;
  fireEvent.keyDown(within(middle).getAllByRole("button")[0]!, { key: "ArrowUp" });
  expect(rows()[1]).toBe(middle);
  fireEvent.keyDown(middle, { key: "End" });
  expect(rows()[2]).toBe(middle);
  fireEvent.keyDown(middle, { key: "Home" });
  expect(rows()[0]).toBe(middle);
  click("恢复初始顺序");
  expect(rows()[1]).toBe(middle);
});

it("splits only the exact unallocated balance among blanks while respecting the published step", () => {
  const q = { ...createSurveyQuestion("allocation", "amount", 1), options,
    config: { optionIds: ids, total: 100, min: 0, step: 1 } };
  render(<Form question={q} initial={{ a: "31" }} />);
  expect(screen.queryByRole("button", { name: /均分/ })).toBeNull();
  change(screen.getAllByRole("spinbutton")[0]!, "30");
  click("将余额均分到 2 个空项");
  expect(screen.getAllByRole("spinbutton").map(input => (input as HTMLInputElement).value)).toEqual(["30", "35", "35"]);
});

it.each(["open", "short"] as const)("links %s text constraints, description, and failure to the input", type => {
  const q = { ...createSurveyQuestion(type, "text", 1), config: { minLength: 3, maxLength: 8, description: "请说明原因" } };
  render(<Form question={q} errors={["回答过短"]} />);
  const field = screen.getByRole("textbox");
  change(field, " A ");
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(field).toHaveAttribute("aria-required", "true");
  expect(field).toHaveAccessibleDescription(/请说明原因.*至少 3 字.*还可输入 5 字.*回答过短/);
  change(field, "ABC");
  expect(screen.queryByText(/至少 3 字/)).toBeNull();
});

it("explains size limits, rejects empty files locally, and can discard a failed attachment", async () => {
  const upload = vi.fn().mockRejectedValue(new Error("private details"));
  const changed = vi.fn();
  render(<QuestionMaterial questionId="file" value={[]} onChange={changed} upload={upload} maxBytes={1024} />);
  const input = screen.getByLabelText("选择文件");
  expect(input).toHaveAccessibleDescription("单个文件上限 1 KiB");
  fireEvent.change(input, { target: { files: [new File([], "empty.txt")] } });
  expect(screen.getByRole("alert")).toHaveTextContent("文件为空");
  expect(upload).not.toHaveBeenCalled();
  await act(async () => { fireEvent.change(input, { target: { files: [new File(["abc"], "brief.txt")] } }); });
  expect(screen.getByText(/brief.txt.*3 B/)).toBeVisible();
  expect(screen.getByRole("alert")).not.toHaveTextContent("private details");
  click("放弃此文件");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "重试上传" })).toBeNull();
  expect(changed).not.toHaveBeenCalled();
});

it("does not record malformed attachment receipts", async () => {
  const upload = vi.fn().mockResolvedValue({ id: "", name: "brief.txt" });
  const changed = vi.fn();
  render(<QuestionMaterial questionId="file" value={[]} onChange={changed} upload={upload} />);
  await act(async () => {
    fireEvent.change(screen.getByLabelText("选择文件"), { target: { files: [new File(["abc"], "brief.txt")] } });
  });
  expect(screen.getByRole("button", { name: "重试上传" })).toBeEnabled();
  expect(changed).not.toHaveBeenCalled();
});

it("serializes signature encoding, releases failed saves, and keeps the editable draft", () => {
  const preparation = vi.fn();
  const upload = vi.fn();
  const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    clearRect: vi.fn(), fillText: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(() => {});
  try {
    render(<QuestionMaterial signature questionId="sign" value={[]} onChange={vi.fn()} upload={upload}
      onPreparationChange={preparation} />);
    change(screen.getByLabelText("键入签名"), "示例");
    click("保存签名");
    click("保存签名");
    expect(encode).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("键入签名")).toBeDisabled();
    act(() => encode.mock.calls[0]![0](null));
    expect(preparation.mock.calls).toEqual([[true], [false]]);
    expect(screen.getByLabelText("键入签名")).toBeEnabled();
    expect(screen.getByLabelText("键入签名")).toHaveValue("示例");
    expect(screen.getByRole("alert")).toBeVisible();
    expect(upload).not.toHaveBeenCalled();
  } finally {
    encode.mockRestore();
    context.mockRestore();
  }
});

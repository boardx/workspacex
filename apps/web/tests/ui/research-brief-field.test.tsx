import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ResearchBriefField } from "@/components/research-studio/guided-research-entry-panel";

function setup(initial: string, { limit = 40000, busy = false, disabled = false } = {}) {
  const submit = vi.fn();
  function Brief() {
    const [value, change] = useState(initial);
    return <ResearchBriefField {...{ value, change, limit, busy, disabled, submit }} />;
  }
  render(<Brief />);
  return { field: screen.getByRole<HTMLTextAreaElement>("textbox", { name: "研究需求" }), submit };
}

it("describes blank input, blocks the shortcut and clears the warning on correction", () => {
  const { field, submit } = setup(" \n ");
  expect(field).toBeInvalid();
  expect(field).toHaveAccessibleDescription(/请输入非空的研究目标/);
  fireEvent.keyDown(field, { key: "Enter", ctrlKey: true });
  expect(submit).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "比较新房和二手房" } });
  expect(field).toBeValid();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(field).toHaveAccessibleDescription(/8 \/ 40000/);
});

it.each(["ctrlKey", "metaKey"])("submits once on %s+Enter outside composition", modifier => {
  const { field, submit } = setup("对比库存");
  const shortcut = { key: "Enter", [modifier]: true };
  expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(true);
  fireEvent.keyDown(field, { ...shortcut, isComposing: true });
  fireEvent.keyDown(field, { ...shortcut, keyCode: 229 });
  expect(submit).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(field, shortcut)).toBe(false);
  fireEvent.keyDown(field, { ...shortcut, repeat: true });
  expect(submit).toHaveBeenCalledOnce();
});

it.each([{ busy: true }, { disabled: true }])("respects the submit guard %o", options => {
  const { field, submit } = setup("对比库存", options);
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });
  expect(submit).not.toHaveBeenCalled();
});

it("rejects an oversized paste in full and allows a selection replacement at the limit", () => {
  const { field } = setup("赣州楼市", { limit: 5 });
  const paste = (text: string) => fireEvent.paste(field, { clipboardData: { getData: () => text } });
  field.setSelectionRange(2, 4);
  expect(paste("住房供需")).toBe(false);
  expect(field).toHaveValue("赣州楼市");
  expect(field).toHaveAccessibleDescription(/粘贴内容超出上限/);
  expect(paste("供\r\n需")).toBe(true);
  // JSDOM dispatches paste without inserting the text.
  fireEvent.change(field, { target: { value: "赣州供\n需" } });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(field).toHaveAccessibleDescription(/5 \/ 5/);
});

it("retains the same selection and returns focus to the field after expanding and folding", () => {
  const value = "供需\n价格\n库存\n融资\n人口";
  const { field } = setup(value);
  field.setSelectionRange(3, 5);
  for (const name of ["展开编辑", "收起编辑"]) {
    const button = screen.getByRole("button", { name });
    expect(button).toHaveAttribute("aria-controls", field.id);
    button.focus();
    fireEvent.click(button);
    expect(field).toHaveFocus();
    expect(field).toHaveValue(value);
    expect(value.slice(field.selectionStart, field.selectionEnd)).toBe("价格");
  }
});

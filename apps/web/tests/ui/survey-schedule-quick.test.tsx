import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n/provider";
import { parseSurveyPublicationMarkdown } from "@repo/contracts/survey-source";
import { CollectionScheduleFields, collectionScheduleError } from "@/components/survey/live/collection-schedule";
import { SurveyCollectionSettingsEditor } from "@/components/survey/live/collection-settings";

const button = (name: string) => screen.getByRole("button", { name });
const start = () => screen.getByLabelText("开始时间");
const end = () => screen.getByLabelText("截止时间");
const change = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

function Schedule() {
  const [starts, setStarts] = useState("2098-02-01T08:00");
  const [expires, setExpires] = useState("2098-02-01T08:30");
  return <CollectionScheduleFields starts={starts} expires={expires} onStartChange={setStarts}
    onEndChange={setExpires} error={collectionScheduleError(starts, expires)} disabled={false} />;
}

it("clears the scheduled start without dropping a customized deadline", () => {
  render(<Schedule />);
  fireEvent.click(button("恢复立即开始"));
  expect(start()).toHaveValue("");
  expect(end()).toHaveValue("2098-02-01T08:30");
  expect(end()).toHaveFocus();
  expect(screen.queryByRole("button", { name: "恢复立即开始" })).toBeNull();
});

it("derives preset states from both real date fields and clears them on manual changes", () => {
  render(<Schedule />);
  for (const days of [1, 7, 14]) {
    const preset = button(days + " 天");
    fireEvent.click(preset);
    expect(preset).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("button", { pressed: true })).toEqual([preset]);
  }
  change(end(), "2098-02-15T09:00");
  expect(screen.queryByRole("button", { pressed: true })).toBeNull();
  change(start(), "2098-02-01T09:00");
  expect(button("14 天")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(button("恢复默认"));
  expect(screen.queryByRole("button", { pressed: true })).toBeNull();
});

it("repairs an inverted date relative to the chosen start and returns focus to the end", () => {
  render(<Schedule />);
  change(end(), "2098-01-01T08:00");
  expect(end()).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("alert")).toBeInTheDocument();
  fireEvent.click(button("截止改为开始后 30 天"));
  expect(start()).toHaveValue("2098-02-01T08:00");
  expect(end()).toHaveValue("2098-03-03T08:00");
  expect(end()).toHaveFocus();
  expect(end()).not.toHaveAttribute("aria-invalid");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("labels the repair relative to now when the selected start has already passed", () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(new Date("2098-01-10T12:00").getTime());
  try {
    render(<Schedule />);
    change(start(), "2098-01-09T08:00");
    change(end(), "2098-01-08T08:00");
    fireEvent.click(button("从现在起 30 天后截止"));
    expect(start()).toHaveValue("2098-01-09T08:00");
    expect(end()).toHaveValue("2098-02-09T12:00");
    expect(end()).toHaveFocus();
    expect(screen.queryByRole("alert")).toBeNull();
  } finally {
    clock.mockRestore();
  }
});

it("associates the live budget and validation message and preserves the response limit on recovery", () => {
  const changed = vi.fn();
  function Editor() {
    const [markdown, setMarkdown] = useState("# 发布设置\n");
    return <SurveyCollectionSettingsEditor markdown={markdown} locked={false}
      onChange={next => { changed(next); setMarkdown(next); }} />;
  }
  render(<Editor />);
  fireEvent.click(screen.getByRole("checkbox"));
  const input = screen.getByLabelText("成功页 Markdown");
  expect(input).toHaveAttribute("maxlength", "10000");
  change(input, "0123456789");
  expect(input).toHaveAccessibleDescription("还可输入 9,990 个字符");
  change(input, " ");
  expect(input).toHaveAccessibleDescription(/还可输入 9,999 个字符 请填写有效成功页内容/);
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(changed).toHaveBeenLastCalledWith("");
  fireEvent.click(button("恢复默认成功页"));
  expect(input).toHaveFocus();
  expect(input).not.toHaveAttribute("aria-invalid");
  expect(screen.getByRole("checkbox")).toBeChecked();
  expect(parseSurveyPublicationMarkdown(changed.mock.calls.at(-1)![0])).toMatchObject({
    ok: true, settings: { responseLimitScope: "browser", successMessageMarkdown: "提交成功，感谢您的参与。" },
  });
});

it("uses the current language when explicitly resetting and offers no reset on a frozen publication", () => {
  const changed = vi.fn();
  const page = (locked: boolean) => <I18nProvider initialLocale="en">
    <SurveyCollectionSettingsEditor markdown={"# 发布设置\n"} locked={locked} onChange={changed} />
  </I18nProvider>;
  const { rerender } = render(page(false));
  const input = screen.getByRole("textbox", { name: "Success-page Markdown" });
  change(input, "sample");
  expect(input).toHaveAccessibleDescription("9,994 characters left");
  fireEvent.click(button("Reset success message"));
  expect(input).toHaveValue("Submitted successfully. Thank you for participating.");
  rerender(page(true));
  expect(input).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Reset success message" })).toBeNull();
});

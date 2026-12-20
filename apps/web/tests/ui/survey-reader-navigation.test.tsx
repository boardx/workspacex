import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Reader } from "@/components/survey/insight/reader";
import type { Draft } from "@/components/survey/insight/paper";

function report(english = false): Draft {
  return {
    paper: {
      english, kind: "survey", title: "满意度", audience: "团队", subtitle: "调查报告", summary: "概要",
      date: "2026-12-01", scope: "v1",
      cover: { kind: "graphic", height: 90, alt: "图示", svg: "<svg/>", source: "", title: "" },
      chapters: ["样本", "线上", "方法", "线下"].map((label, index) => ({
        label, title: label + "说明", blocks: [{ kind: "p" as const, text: index % 2 ? "渠道证据" : "其他信息" }],
      })),
    },
    exportable: true,
    options: { kind: "survey", title: "满意度", audience: "团队", focus: "" },
  };
}
function reader(draft: Draft, onChange: (next: Draft) => void = vi.fn()) {
  return <Reader draft={draft} onChange={onChange} onCreate={vi.fn()} onBack={vi.fn()} stale={false} />;
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const search = () => screen.getByRole("searchbox");
const query = (value: string) => fireEvent.change(search(), { target: { value } });
const key = (element: HTMLElement, key: string) => fireEvent.keyDown(element, { key });
const section = (title: string) => screen.getByRole("heading", { name: title }).closest("section");

it("navigates only matching chapters from search and enters the highlighted section", () => {
  render(reader(report()));
  search().focus();
  query("渠道");
  key(search(), "ArrowDown");
  expect(screen.getByRole("status")).toHaveTextContent("1 / 2 · 线上");
  key(search(), "End");
  expect(screen.getByRole("status")).toHaveTextContent("2 / 2 · 线下");
  key(search(), "ArrowUp");
  key(search(), "ArrowDown");
  expect(search()).toHaveFocus();
  key(search(), "Enter");
  expect(section("线下说明")).toHaveFocus();
  expect(button(/^04\s+线下$/)).toHaveAttribute("aria-current", "location");
});

it("moves focus among filtered contents entries without jumping the article before Enter", () => {
  render(reader(report()));
  query("渠道");
  const first = button(/^02\s+线上$/);
  const last = button(/^04\s+线下$/);
  first.focus();
  key(first, "ArrowDown");
  expect(last).toHaveFocus();
  key(last, "ArrowDown");
  expect(last).toHaveFocus();
  key(last, "Home");
  expect(first).toHaveFocus();
  key(first, "End");
  expect(last).toHaveFocus();
  key(last, "ArrowUp");
  expect(first).toHaveFocus();
  key(first, "Enter");
  expect(section("线上说明")).toHaveFocus();
});

it("keeps composing text intact and restores the entire contents and focus after a failed search", () => {
  render(reader(report(true)));
  query("not found");
  fireEvent.keyDown(search(), { key: "Escape", isComposing: true });
  expect(screen.getByText("No matching chapters")).toBeVisible();
  fireEvent.click(button("Clear search"));
  expect(search()).toHaveValue("");
  expect(search()).toHaveFocus();
  expect(button(/^01\s+样本$/)).toBeInTheDocument();
});

it("keeps the search and reading position through edits, undo and redo, but resets on regeneration", () => {
  const draft = report();
  const save = vi.fn();
  const ui = render(reader(draft, save));
  query("渠道");
  fireEvent.click(button(/^04\s+线下$/));
  fireEvent.click(button("编辑报告"));
  fireEvent.change(screen.getByLabelText("执行摘要"), { target: { value: "编辑后" } });
  fireEvent.click(button("保存修改"));
  expect(save).toHaveBeenCalledTimes(1);
  const edited = save.mock.calls[0]![0] as Draft;
  for (const next of [edited, draft, edited]) {
    ui.rerender(reader(next));
    expect(search()).toHaveValue("渠道");
    expect(button(/^04\s+线下$/)).toHaveAttribute("aria-current", "location");
  }
  ui.rerender(reader(report()));
  expect(search()).toHaveValue("");
  expect(button(/^01\s+样本$/)).toHaveAttribute("aria-current", "location");
});

it("resets the search for a different report scope or kind", () => {
  const draft = report();
  const ui = render(reader(draft));
  query("渠道");
  ui.rerender(reader({ ...draft, paper: { ...draft.paper, scope: "v2" } }));
  expect(search()).toHaveValue("");
  query("渠道");
  ui.rerender(reader({ ...draft, paper: { ...draft.paper, scope: "v2", kind: "consulting" } }));
  expect(search()).toHaveValue("");
});

it("allows a keyboard reader to focus a wide evidence table and identify its columns", () => {
  const draft = report();
  draft.paper.chapters[0]!.blocks = [{
    kind: "table", title: "作答覆盖率", headers: ["问题", "人数"], rows: [["满意度", "20"]], widths: [60, 40], source: "有效答卷",
  }];
  render(reader(draft));
  const region = screen.getByRole("region", { name: "作答覆盖率" });
  expect(region).toHaveAttribute("tabindex", "0");
  expect(region).toContainElement(screen.getByRole("table", { name: "作答覆盖率" }));
  expect(screen.getByRole("columnheader", { name: "人数" })).toHaveAttribute("scope", "col");
});

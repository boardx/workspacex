import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ResearchPaper } from "@/components/research-studio/research-paper";
import { ResearchPrototypeReport } from "@/components/research-studio/research-prototype-report";
import type { ReportDocument } from "@/lib/research-report-document";

const report: ReportDocument = {
  title: "海外储能研究",
  summary: "行业概览",
  sections: [
    { sectionId: "asia", title: "亚洲出口", body: "### 亚洲储能需求\n\n需求增长。" },
    { sectionId: "eu", title: "欧洲出口", body: "### EU 储能准入政策\n\n准入要求。" },
  ],
  references: [],
};

function openOutline() {
  const select = vi.fn();
  render(
    <ResearchPaper
      report={report} files={null} prompt={vi.fn()} topic={report.title}
      view="output" select={select} open close={vi.fn()} output
      history={false} sources={0} writing={false}
    >
      <ResearchPrototypeReport document={report} sources={0} onRegenerate={vi.fn()} disabled={false} />
    </ResearchPaper>,
  );
  const trigger = screen.getByTestId("canvas-contents");
  fireEvent.click(trigger);
  const outline = within(screen.getByRole("region", { name: "目录" }));
  const search = outline.getByRole("searchbox", { name: "搜索章节" });
  return { trigger, outline, search, select };
}

it("matches every term in any order and normalizes full-width chapter numbers", () => {
  const { outline, search } = openOutline();
  fireEvent.change(search, { target: { value: "  政策　储能  ｅｕ " } });
  expect(outline.getByRole("button", { name: "EU 储能准入政策" })).toBeVisible();
  expect(outline.queryByRole("button", { name: "亚洲储能需求" })).not.toBeInTheDocument();
  expect(outline.getByRole("status")).toHaveTextContent("1 / 5");
  fireEvent.change(search, { target: { value: "２． 出口" } });
  expect(outline.getByRole("button", { name: "2. 欧洲出口" })).toBeVisible();
  expect(outline.queryByRole("button", { name: "1. 亚洲出口" })).not.toBeInTheDocument();
});

it("clears an empty result back to the focused search field and dismisses on a second Escape", () => {
  const { trigger, outline, search, select } = openOutline();
  fireEvent.change(search, { target: { value: "无此章节" } });
  expect(outline.getByRole("status")).toHaveTextContent("暂无匹配章节");
  fireEvent.keyDown(search, { key: "Enter" });
  expect(select).not.toHaveBeenCalled();
  const clear = outline.getByRole("button", { name: "清空" });
  clear.focus();
  fireEvent.click(clear);
  expect(search).toHaveValue("");
  expect(search).toHaveFocus();
  expect(outline.queryByRole("status")).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: "亚洲" } });
  const match = outline.getByRole("button", { name: "亚洲储能需求" });
  match.focus();
  fireEvent.keyDown(match, { key: "Escape" });
  expect(search).toHaveFocus();
  expect(search).toHaveValue("");
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  fireEvent.keyDown(search, { key: "Escape" });
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(trigger).toHaveFocus();
});

it("focuses the matching subsection on deliberate Enter and tracks reading position on reopen", async () => {
  const { trigger, outline, search, select } = openOutline();
  const target = screen.getByRole("heading", { name: "EU 储能准入政策" });
  target.scrollIntoView = vi.fn();
  search.focus();
  fireEvent.change(search, { target: { value: "准入" } });
  fireEvent.keyDown(search, { key: "Enter", isComposing: true });
  fireEvent.keyDown(search, { key: "Enter", keyCode: 229 });
  fireEvent.keyDown(search, { key: "Enter", repeat: true });
  expect(select).not.toHaveBeenCalled();
  fireEvent.keyDown(search, { key: "Enter" });
  await waitFor(() => expect(target).toHaveFocus());
  expect(select).toHaveBeenCalledTimes(1);
  expect(select).toHaveBeenCalledWith("output");
  expect(target.scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  expect(trigger).toHaveAttribute("aria-expanded", "false");

  // jsdom has no layout. Model both visible headings as the reader scrolls back up.
  const earlier = screen.getByRole("heading", { name: "亚洲储能需求" });
  for (const heading of [earlier, target]) {
    heading.getClientRects = () => Object.assign([heading.getBoundingClientRect()], {
      item: (index: number) => index === 0 ? heading.getBoundingClientRect() : null,
    });
  }
  earlier.getBoundingClientRect = () => new DOMRect(0, -450, 300, 32);
  target.getBoundingClientRect = () => new DOMRect(0, 90, 300, 32);
  fireEvent.click(trigger);
  expect(search).toHaveValue("");
  expect(outline.getByRole("button", { current: "location" })).toHaveTextContent("EU 储能准入政策");
  fireEvent.click(trigger);
  earlier.getBoundingClientRect = () => new DOMRect(0, 90, 300, 32);
  target.getBoundingClientRect = () => new DOMRect(0, 630, 300, 32);
  fireEvent.click(trigger);
  expect(outline.getByRole("button", { current: "location" })).toHaveTextContent("亚洲储能需求");
});

it("focuses the section heading when clicking the chapter rather than a subsection", async () => {
  const { outline } = openOutline();
  const heading = screen.getByRole("heading", { name: "2. 欧洲出口" });
  const section = heading.closest("section")!;
  section.scrollIntoView = vi.fn();
  fireEvent.click(outline.getByRole("button", { name: "2. 欧洲出口" }));
  await waitFor(() => expect(heading).toHaveFocus());
  expect(section.scrollIntoView).toHaveBeenCalledWith({ block: "start" });
});

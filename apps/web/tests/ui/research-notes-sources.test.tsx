import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { ResearchLiveNotes } from "@/components/research-studio/research-live-notes";
import { I18nProvider } from "@/lib/i18n/provider";
import { runtimeFixture } from "../guided-runtime-fixture";

function notesFixture() {
  const state = runtimeFixture("research");
  state.outline.push({ ...state.outline[0]!, id: "o2", title: "市场章节", order: 1 });
  const task = state.tasks[0]!;
  state.tasks.push(
    { ...task, id: "same-section" },
    { ...task, id: "t2", sectionId: "o2", searchAttempts: [{ query: "grid demand", status: "succeeded", errorCode: null }] },
  );
  const shared = {
    ...state.sources[0]!, taskIds: ["t1", "same-section", "t2"], verifiedExcerpt: "第一份逐字证据。",
    presentation: { title: "政策原文", summary: "储能准入要求。" },
  };
  state.sources = [
    shared,
    { ...shared, id: "second", taskIds: [], url: "https://www.example.org/two",
      presentation: { title: "费率表", summary: "第二份政策的摘要。" }, verifiedExcerpt: "费率原文。" },
    { ...shared, id: "third", taskIds: [], url: "https://grid.example.net/forecast",
      presentation: { title: "需求预测", summary: "需求预测摘要。" }, verifiedExcerpt: "预测原文。" },
    { ...shared, id: "mirrored", taskId: "t2", taskIds: [], url: "https://copy.example.com/article",
      presentation: { title: "转载", summary: "  储能准入要求。  " }, verifiedExcerpt: "转载文章原文。" },
    { ...shared, id: "market", taskId: "t2", taskIds: [], url: "https://data.example.com/market",
      presentation: { title: "市场简报", summary: "市场供需摘要。" }, verifiedExcerpt: "市场原文。" },
    { ...shared, id: "excluded", url: "https://excluded.example.com/stale", decision: "excluded" },
    { ...shared, id: "pending", url: "https://pending.example.com/stale", decision: "pending" },
    { ...shared, id: "snippet", url: "https://snippet.example.com/stale", verifiedExcerpt: undefined },
  ];
  return state;
}

it("shows each website before additional pages from the same host and keeps every verified link", () => {
  const { container } = render(<ResearchLiveNotes state={notesFixture()} />);
  const first = within(screen.getByText("政策章节").closest("section")!);
  expect(first.getByText("3 个来源")).toBeVisible();
  expect(first.getByText("2 个域名")).toBeVisible();
  const websites = within(first.getByRole("list", { name: "已获取的研究资料" }));
  expect(websites.getAllByRole("link").map(link => link.getAttribute("href"))).toEqual([
    "https://example.org/policy", "https://grid.example.net/forecast", "https://www.example.org/two",
  ]);
  expect(container.querySelector('a[href*="/stale"]')).toBeNull();
  expect(first.getByText("需求预测摘要。")).toBeVisible();
});

it("shows each highlight only once across sections without dropping shared evidence or queries", () => {
  const state = notesFixture();
  const view = render(<ResearchLiveNotes state={state} />);
  const second = within(screen.getByText("市场章节").closest("section")!);
  expect(screen.getAllByText("储能准入要求。")).toHaveLength(1);
  expect(second.getByText("市场供需摘要。")).toBeVisible();
  expect(within(second.getByRole("list", { name: "已获取的研究资料" })).getAllByRole("link")).toHaveLength(3);
  fireEvent.click(second.getByText("查看摘录"));
  for (const excerpt of ["第一份逐字证据。", "转载文章原文。", "市场原文。"]) expect(second.getByText(excerpt)).toBeVisible();
  fireEvent.click(second.getByText(/实际检索词/));
  expect(second.getByText("grid demand")).toBeVisible();
  view.rerender(<ResearchLiveNotes state={{ ...state, outline: state.outline.slice(1) }} />);
  expect(screen.getByText("储能准入要求。")).toBeVisible();
});

it("counts only browsable domains, retaining approved internal and manual evidence in the disclosure", () => {
  const state = runtimeFixture("research");
  const source = { ...state.sources[0]!, verifiedExcerpt: "Original evidence" };
  state.sources = [
    source,
    { ...source, id: "internal", title: "Internal reference", url: "https://internal.workspacex.local/1", verifiedExcerpt: "Internal evidence" },
    { ...source, id: "manual", title: "Provided file", addedByUser: true, url: "https://manual.example.org/doc", verifiedExcerpt: "Manual evidence" },
  ];
  render(<I18nProvider initialLocale="en"><ResearchLiveNotes state={state} /></I18nProvider>);
  expect(screen.getByText("3 sources")).toBeVisible();
  expect(screen.getByText("1 domain")).toBeVisible();
  expect(within(screen.getByRole("list")).getAllByRole("link")).toHaveLength(1);
  fireEvent.click(screen.getByText("View excerpts"));
  expect(screen.getByText("Internal evidence")).toBeVisible();
  expect(screen.getByText("Manual evidence")).toBeVisible();
  expect(screen.queryByText("internal.workspacex.local")).not.toBeInTheDocument();
});

it("orders sections by their plan positions and matches each card number with its verified excerpt", () => {
  const state = notesFixture();
  state.outline.reverse();
  render(<ResearchLiveNotes state={state} />);
  expect(screen.getAllByRole("heading", { level: 3 }).map(heading => heading.textContent))
    .toEqual(["政策章节", "市场章节"]);
  const first = within(screen.getByText("政策章节").closest("section")!);
  const cards = within(first.getByRole("list")).getAllByRole("link");
  expect(cards[1]).toHaveAttribute("title", "在新标签页打开《需求预测》");
  fireEvent.click(first.getByText("查看摘录"));
  const region = first.getByRole("region", { name: "政策章节的核验摘录" });
  const figures = within(region).getAllByRole("figure");
  expect(figures).toHaveLength(cards.length);
  cards.forEach((card, index) => {
    const figure = within(figures[index]!);
    expect(within(card).getByText(String(index + 1))).toBeInTheDocument();
    expect(figure.getByText(`${index + 1}.`)).toBeVisible();
    expect(figure.getByRole("link")).toHaveAttribute("href", card.getAttribute("href"));
  });
  expect(figures[1]).toHaveTextContent("预测原文。");
});

it("closes the queries before the excerpts and returns keyboard focus to the correct disclosure", () => {
  render(<ResearchLiveNotes state={notesFixture()} />);
  const second = within(screen.getByText("市场章节").closest("section")!);
  const toggle = second.getByText("查看摘录").closest("summary")!;
  fireEvent.click(toggle);
  const region = second.getByRole("region", { name: "市场章节的核验摘录" });
  region.focus();
  expect(region).toHaveFocus();
  const queries = second.getByText(/实际检索词/);
  fireEvent.click(queries);
  expect(second.getByText("grid demand")).toBeVisible();
  queries.focus();
  fireEvent.keyDown(queries, { key: "Escape" });
  expect(queries).toHaveFocus();
  expect(second.getByText("grid demand")).not.toBeVisible();
  expect(region).toBeVisible();
  fireEvent.keyDown(queries, { key: "Escape", repeat: true });
  expect(region).toBeVisible();
  fireEvent.keyDown(queries, { key: "Escape" });
  expect(region).not.toBeVisible();
  expect(toggle).toHaveFocus();
});

it("keeps verified text from broken or non-web source URLs without offering a web link", () => {
  const state = runtimeFixture("research");
  const source = state.sources[0]!;
  state.sources = [
    { ...source, title: "旧档案", url: "no longer available", verifiedExcerpt: "存档摘录" },
    { ...source, id: "file", title: "资料库", url: "ftp://archive.example.net/file", verifiedExcerpt: "附件摘录" },
  ];
  render(<ResearchLiveNotes state={state} />);
  expect(screen.getByText("2 个来源")).toBeVisible();
  expect(screen.queryByText(/个域名/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("查看摘录"));
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.getByText("存档摘录")).toBeVisible();
  expect(screen.getByText("附件摘录")).toBeVisible();
});

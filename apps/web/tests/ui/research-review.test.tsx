import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ResearchDelivery, ResearchMethod, ResearchReview } from "@/components/research-studio/guided-research-review";
import { reviewTasks } from "@/lib/research-review";
import { runtimeFixture } from "../guided-runtime-fixture";

it("keeps only accepted excerpts and indexes shared evidence once per task", () => {
  const state = runtimeFixture("research");
  state.tasks.push({...state.tasks[0]!, id:"t2"});
  const source = {...state.sources[0]!, verifiedExcerpt:"已核实", taskIds:["t1","t2"]};
  state.sources.push(source, {...source, id:"excluded", decision:"excluded"}, {...source, id:"pending",decision:"pending"});
  expect(reviewTasks(state).map(row => row.records)).toEqual([[source],[source]]);
});

it("filters missing evidence and exposes actual attempts", async () => {
  const state = runtimeFixture("research");
  state.tasks[0]!.searchAttempts = [{query:"follow-up query",status:"succeeded",errorCode:null}];
  render(<ResearchReview state={state}/>);
  fireEvent.click(screen.getByText(/检索记录与证据/));
  const input = await screen.findByRole("searchbox");
  fireEvent.change(input,{target:{value:"follow-up"}});
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByText(/暂无已采纳/)).toBeInTheDocument();
  fireEvent.change(input,{target:{value:"no match"}});
  expect(screen.getByRole("status")).toHaveTextContent("没有匹配");
});

it("appends the selected method without replacing the user's goal or silently truncating", () => {
  const change = vi.fn();
  const view = render(<ResearchMethod goal="赣南脐橙" limit={40000} disabled={false} change={change}/>);
  fireEvent.click(screen.getByText(/选择研究框架/));
  fireEvent.click(screen.getByText("企业 AI 转型咨询"));
  const sample = screen.getByText(/报告节选/).closest("details")!;
  expect(sample.open).toBe(false);
  fireEvent.click(screen.getByText("加入研究要求"));
  expect(screen.getByTestId("research-method")).not.toHaveAttribute("open");
  expect(change.mock.calls[0]![0]).toMatch(/^赣南脐橙[\s\S]+人工复核/);
  view.rerender(<ResearchMethod goal="赣南脐橙" limit={10} disabled={false} change={change}/>);
  expect(screen.getByText("加入研究要求")).toBeDisabled();
});

it("downloads the brief and full report separately with references", () => {
  const blobs: Blob[] = [];
  const create = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: (blob: Blob) => {
    blobs.push(blob);
    return "blob:research";
  }});
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.useFakeTimers();
  try {
    render(<ResearchDelivery report={{title:"研究",summary:"摘要",conclusion:"结论",sections:[{sectionId:"1",title:"渠道",body:"明细"}],references:[{number:1,title:"依据",url:"https://example.org/"}]}}/>);
    fireEvent.click(screen.getByText(/管理层摘要/));
    fireEvent.click(screen.getByText(/完整报告/));
    expect(clicked).toHaveBeenCalledTimes(2);
    expect(blobs[1]!.size).toBeGreaterThan(blobs[0]!.size);
  } finally {
    vi.clearAllTimers();
    vi.useRealTimers();
    clicked.mockRestore();
    if (create) Object.defineProperty(URL, "createObjectURL", create);
    else Reflect.deleteProperty(URL, "createObjectURL");
  }
});

it("keeps original tables and only plots simple comparable quantities", async () => {
  const { ResearchReportMarkdown } = await import("@/components/research-studio/guided-research-report-document");
  const table = (amount: string) => <ResearchReportMarkdown text={`|渠道|回款（元）|\n|---|---|\n|直发|56|\n|平台|${amount}|`} references={[]} />;
  const view = render(table("28"));
  expect(view.container.querySelector("figure [style*='50%']")).toBeTruthy();
  expect(screen.getByRole("table")).toHaveTextContent("28");
  view.rerender(table("28 万元"));
  expect(view.container.querySelector("figure")).toBeNull();
  expect(screen.getByRole("table")).toHaveTextContent("28 万元");
});

async function openReview(state = runtimeFixture("research")) {
  render(<ResearchReview state={state} />);
  fireEvent.click(screen.getByText(/检索记录与证据/));
  return screen.findByRole("searchbox", { name: "筛选问题、检索词或原文" });
}

it("removes only explicitly disabled chapters from the coverage counts and keeps older tasks", async () => {
  const state = runtimeFixture("research");
  state.outline.push({ ...state.outline[0]!, id: "disabled", enabled: false });
  state.tasks.push(
    { ...state.tasks[0]!, id: "hidden", sectionId: "disabled", title: "停用任务" },
    { ...state.tasks[0]!, id: "legacy", sectionId: "archived", title: "历史任务" },
  );
  state.sources[0]!.verifiedExcerpt = "共享的政策依据";
  state.sources[0]!.taskIds = ["t1", "hidden"];
  await openReview(state);
  expect(screen.getByText(/检索记录与证据/)).toHaveTextContent("1/2");
  expect(screen.getByRole("progressbar")).toHaveAttribute("max", "2");
  expect(screen.queryByText(/停用任务/)).not.toBeInTheDocument();
  expect(screen.getByText(/历史任务/)).toBeVisible();
});

it("hides the review when all associated chapters have been disabled", () => {
  const state = runtimeFixture("research");
  state.outline[0]!.enabled = false;
  render(<ResearchReview state={state} />);
  expect(screen.queryByText(/检索记录与证据/)).not.toBeInTheDocument();
});

it("matches full-width terms across task, retry, source domain, display title and verified excerpt", async () => {
  const state = runtimeFixture("research");
  state.tasks.push({ ...state.tasks[0]!, id: "other", title: "电价" });
  state.tasks[0]!.title = "并网条件";
  state.tasks[0]!.searchAttempts = [{ query: "Updated EU rules", status: "succeeded", errorCode: null }];
  state.sources[0]!.presentation = { title: "官方规范", summary: "政策简述" };
  state.sources[0]!.verifiedExcerpt = "企业须出具容量证明。";
  const search = await openReview(state);
  const terms = "ＳＴＯＲＡＧＥ  并网 updated  ＥＸＡＭＰＬＥ.org 官方 容量";
  fireEvent.change(search, { target: { value: terms } });
  expect(screen.getByRole("status")).toHaveTextContent("匹配结果 1 / 2");
  expect(screen.queryByText(/电价/)).not.toBeInTheDocument();
  expect(screen.getByText("并网条件").closest("summary")).toHaveTextContent("1 条摘录");
  fireEvent.click(screen.getByText("并网条件"));
  expect(screen.getByText("检索完成 · Updated EU rules")).toBeVisible();
  expect(screen.getByRole("link", { name: /官方规范 · example\.org/ })).toHaveAttribute("href", state.sources[0]!.url);
  expect(screen.queryByText("未记录检索详情。")).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: terms + " 电价" } });
  expect(screen.getByRole("status")).toHaveTextContent("没有匹配的任务");
});

it("distinguishes failed searches from evidence gaps and shows the original query without attempt details", async () => {
  const state = runtimeFixture("research");
  state.tasks[0]!.title = "储能政策";
  state.tasks.push({
    ...state.tasks[0]!, id: "failed", title: "电价趋势", query: "historical tariff",
    status: "failed", errorCode: "RESEARCH_SEARCH_FAILED", searchAttempts: [],
  });
  await openReview(state);
  expect(screen.getByText("储能政策").closest("summary")).toHaveTextContent("暂无已采纳的核验摘录");
  fireEvent.click(screen.getByText("储能政策"));
  expect(screen.getByText("电价趋势").closest("summary")).toHaveTextContent("检索未成功");
  fireEvent.click(screen.getByText("电价趋势"));
  expect(screen.getByText("原始检索词 · storage grid policy")).toBeVisible();
  expect(screen.getByText("原始检索词 · historical tariff")).toBeVisible();
  const notices = screen.getAllByText("未记录检索详情。");
  expect(notices).toHaveLength(2);
  for (const notice of notices) expect(notice).toBeVisible();
});

it("resets both review filters and restores focus on click or Escape outside IME composition", async () => {
  const state = runtimeFixture("research");
  state.sources[0]!.verifiedExcerpt = "政策依据";
  const search = await openReview(state);
  const missing = screen.getByRole("checkbox", { name: "仅看缺少摘录的任务" });
  for (const action of ["click", "Escape"]) {
    fireEvent.change(search, { target: { value: "policy" } });
    fireEvent.click(missing);
    expect(screen.getByRole("status")).toHaveTextContent("没有匹配的任务");
    const reset = screen.getByRole("button", { name: "清除筛选" });
    if (action === "click") {
      reset.focus();
      fireEvent.click(reset);
    } else {
      search.focus();
      fireEvent.keyDown(search, { key: "Escape", isComposing: true });
      fireEvent.keyDown(search, { key: "Escape", keyCode: 229 });
      expect(search).toHaveValue("policy");
      expect(missing).toBeChecked();
      fireEvent.keyDown(search, { key: "Escape" });
    }
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
    expect(missing).not.toBeChecked();
    expect(reset).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByText(/1 条摘录/)).toBeVisible();
  }
});

it("matches a source URL path alongside task terms without changing the coverage totals", async () => {
  const state = runtimeFixture("research");
  state.tasks[0]!.title = "政策记录";
  state.tasks.push({ ...state.tasks[0]!, id: "other", title: "市场记录" });
  const source = state.sources[0]!;
  state.sources = [
    { ...source, verifiedExcerpt: "政策摘录", url: "https://example.org/archive/GD-509" },
    { ...source, id: "other-source", taskId: "other", verifiedExcerpt: "市场摘录", url: "https://example.org/archive/GD-510" },
  ];
  const search = await openReview(state);
  fireEvent.change(search, { target: { value: "记录   ＡＲＣＨＩＶＥ／ＧＤ-５０９" } });
  expect(screen.getByRole("status")).toHaveTextContent("匹配结果 1 / 2");
  expect(screen.getByText("政策记录")).toBeVisible();
  expect(screen.queryByText("市场记录")).not.toBeInTheDocument();
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "2");
});

it("closes a task on Escape without losing its filter, then clears the filter before exiting the review", async () => {
  const state = runtimeFixture("research");
  state.sources[0]!.verifiedExcerpt = "政策摘录";
  const search = await openReview(state);
  const review = screen.getByText(/检索记录与证据/).closest("summary")!;
  fireEvent.change(search, { target: { value: "policy" } });
  const task = screen.getByText("storage grid policy").closest("summary")!;
  fireEvent.click(task);
  const link = screen.getByRole("link");
  link.focus();
  fireEvent.keyDown(link, { key: "Escape" });
  expect(task).toHaveFocus();
  expect(link).not.toBeVisible();
  expect(search).toHaveValue("policy");
  search.focus();
  fireEvent.keyDown(search, { key: "Escape" });
  expect(search).toHaveValue("");
  expect(search).toHaveFocus();
  fireEvent.keyDown(search, { key: "Escape", repeat: true });
  expect(search).toBeVisible();
  fireEvent.keyDown(search, { key: "Escape" });
  expect(review).toHaveFocus();
  expect(review.closest("details")).not.toHaveAttribute("open");
});

it("retains verified records from internal, manual or unavailable sources as text only", async () => {
  const state = runtimeFixture("research");
  const source = state.sources[0]!;
  state.sources = [
    { ...source, title: "内部文档", url: "http://INTERNAL.workspacex.local./1", verifiedExcerpt: "内部摘录" },
    { ...source, id: "manual", title: "上传文件", addedByUser: true, verifiedExcerpt: "手动摘录" },
    { ...source, id: "legacy", title: "历史资料", url: "unavailable", verifiedExcerpt: "历史摘录" },
    { ...source, id: "file", title: "归档附件", url: "ftp://archive.example.org/file", verifiedExcerpt: "附件摘录" },
    { ...source, id: "legacy-user", title: "带用户名的来源", url: "https://guest@example.org/doc", verifiedExcerpt: "旧版摘录" },
  ];
  await openReview(state);
  fireEvent.click(screen.getByText("storage grid policy"));
  expect(screen.getByText("5 条摘录")).toBeVisible();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  for (const record of state.sources) {
    const quote = screen.getByText(record.title).closest("blockquote");
    expect(quote).toBeVisible();
    expect(quote).toHaveTextContent(record.verifiedExcerpt!);
  }
});

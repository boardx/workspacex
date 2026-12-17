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

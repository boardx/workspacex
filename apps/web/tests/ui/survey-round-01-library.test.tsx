import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LiveSurveyLibrary } from "@/components/survey/live/survey-library";
import { filterLibrary, readLibraryRows, summarizeSurvey } from "@/lib/survey/library-rows";

const { request, push } = vi.hoisted(() => ({ request: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/survey/runtime-client", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/survey/runtime-client")>(), surveyRequest: request,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push }) }));
afterEach(() => { cleanup(); request.mockReset(); push.mockReset(); });

const survey = {
  id: "a/b", title: "回访Ｑ１", version: 3, tags: ["VIP", " vip ", "配送组"], status: "collecting",
  updatedAt: "2026-12-15T09:00:00+08:00",
  publication: {
    status: "collecting", token: "do-not-index", version: 2, expiresAt: "2099-12-31T12:00:00.000Z",
    questions: [{ type: "open", title: "购入日期" }, { type: "description", title: "阅读" }, { type: "open", title: "配送速度" }],
  },
  responses: [{ id: "r1", quality: "review" }, { id: "r2", quality: "review", analysis: "excluded" }],
};
const another = {
  ...survey, id: "a", title: "二期", tags: ["VIP"], responses: [{ id: "r1", quality: "normal" }],
  updatedAt: "2026-12-15T08:00:00.000Z",
};
const other = { ...survey, title: "其他", id: "b", tags: ["  "], responses: [], updatedAt: "yesterday" };
const entries = [survey, another, other];
const rows = readLibraryRows(entries).items.map(summarizeSurvey);
function matches(query: string, sort = "updated") {
  return filterLibrary(rows, { query, sort, privacy: "", reviewOnly: false, statusFilter: null, tags: [], locale: "zh-CN", now: Date.now() }).visibleItems;
}
async function show() {
  request.mockResolvedValueOnce(entries);
  render(<LiveSurveyLibrary projectId="p/1" />);
  return screen.findByTestId("survey-card-a/b");
}
const search = () => screen.getByLabelText("搜索问卷");
const query = (value: string) => fireEvent.change(search(), { target: { value } });

it("finds terms across title, tags and snapshot with a question number, never by invitation token", () => {
  expect(matches("回访 q1 vip 配送速度")).toMatchObject([{ question: "Q2 · 配送速度", row: { item: { title: survey.title } } }]);
  expect(matches("购入 配送速度")).toHaveLength(3);
  expect(matches("do-not-index")).toHaveLength(0);
  expect(matches("a/b")).toHaveLength(1);
  expect(matches("a/")).toHaveLength(0);
});
it("orders by absolute update instant with unknown dates last and by usable and pending response counts", () => {
  expect(matches("").map(r => r.row.item.id)).toEqual(["a", "a/b", "b"]);
  expect(matches("", "review")[0]?.row).toMatchObject({ item: { id: "a/b" }, review: 1 });
  expect(matches("", "included")[0]?.row.item.id).toBe("a");
});
it("switches between tag union, intersection and untagged records, counting once per survey", async () => {
  const first = await show();
  const vip = screen.getByTestId("survey-tag-VIP");
  expect(vip).toHaveTextContent("VIP 2");
  fireEvent.click(vip);
  fireEvent.click(screen.getByTestId("survey-tag-配送组"));
  expect(screen.getAllByRole("article")).toHaveLength(2);
  fireEvent.click(screen.getByLabelText("同时包含所选标签"));
  expect(screen.getAllByRole("article")).toEqual([first]);
  fireEvent.click(screen.getByRole("button", { name: "无标签" }));
  expect(screen.getByRole("article")).toHaveTextContent("其他");
  expect(vip).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(screen.getByTestId("survey-tag-all"));
  expect(screen.getAllByRole("article")).toHaveLength(3);
});
it("preserves tag filters when clearing text and opens only a single result outside IME composition", async () => {
  await show();
  fireEvent.click(screen.getByTestId("survey-tag-VIP"));
  query("二期");
  fireEvent.keyDown(search(), { key: "Escape" });
  expect(search()).toHaveValue("");
  expect(screen.getAllByRole("article")).toHaveLength(2);
  query("配送速度");
  fireEvent.keyDown(search(), { key: "Enter" });
  fireEvent.click(screen.getByRole("button", { name: "清除搜索" }));
  expect(search()).toHaveFocus();
  query("回访");
  fireEvent.keyDown(search(), { key: "Enter", isComposing: true });
  expect(push).not.toHaveBeenCalled();
  fireEvent.keyDown(search(), { key: "Enter" });
  expect(push).toHaveBeenCalledWith("/studio/survey/a%2Fb/design?projectId=p%2F1");
});
it("drops vanished tag selections while preserving renamed spellings after refresh", async () => {
  await show();
  fireEvent.click(screen.getByTestId("survey-tag-VIP"));
  fireEvent.click(screen.getByTestId("survey-tag-配送组"));
  request.mockResolvedValueOnce([{ ...another, tags: ["vip"] }, other]);
  fireEvent.click(screen.getByRole("button", { name: "刷新问卷" }));
  await waitFor(() => expect(screen.getByTestId("survey-tag-vip")).toHaveAttribute("aria-pressed", "true"));
  expect(screen.getByRole("article")).toHaveTextContent("二期");
  request.mockResolvedValueOnce([other]);
  fireEvent.click(screen.getByRole("button", { name: "刷新问卷" }));
  await waitFor(() => expect(screen.getByRole("article")).toHaveTextContent("其他"));
});
it("keeps malformed refresh results read-only but retains a scoped route to analysis", async () => {
  const first = await show();
  request.mockResolvedValueOnce([null]);
  fireEvent.click(screen.getByRole("button", { name: "刷新问卷" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("上次加载");
  fireEvent.pointerDown(within(first).getByRole("button", { name: /更多操作/ }), { button: 0, ctrlKey: false });
  const menu = within(await screen.findByRole("menu"));
  expect(menu.queryByRole("menuitem", { name: "复制答题链接" })).toBeNull();
  expect(menu.getByRole("menuitem", { name: "删除问卷" })).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(menu.getByRole("menuitem", { name: "分析与报告" }));
  expect(push).toHaveBeenCalledWith("/studio/survey/a%2Fb/report?projectId=p%2F1");
});
it("bounds the initial result list, focuses the first appended card and searches beyond the limit", async () => {
  request.mockResolvedValueOnce(Array.from({ length: 31 }, (_, i) => ({ ...other, id: String(i), title: "回访" + i })));
  render(<LiveSurveyLibrary />);
  fireEvent.click(await screen.findByText(/加载更多/));
  expect(screen.getByText("回访30")).toHaveFocus();
  query("回访30");
  expect(screen.getByRole("article")).toHaveTextContent("回访30");
  query("");
  expect(screen.queryByText("回访30")).not.toBeInTheDocument();
  query("回访30");
  expect(screen.getByRole("article")).toHaveTextContent("回访30");
}, 15000);

it("limits text searches to their chosen fields and only accepts a complete survey ID", async () => {
  await show();
  const scope = screen.getByLabelText("搜索范围");
  const choose = (value: string) => fireEvent.change(scope, { target: { value } });
  choose("title");
  query("回访 q1");
  expect(screen.getByRole("article")).toHaveTextContent("回访Ｑ１");
  query("配送");
  expect(screen.queryByRole("article")).toBeNull();
  choose("tag");
  expect(screen.getByRole("article")).toHaveTextContent("配送组");
  choose("question");
  expect(screen.getAllByRole("article")).toHaveLength(3);
  expect(screen.getAllByText("Q2 · 配送速度")).toHaveLength(3);
  query("VIP");
  expect(screen.queryByRole("article")).toBeNull();
  choose("id");
  for (const raw of ["a/", "回访", "do-not-index"]) {
    query(raw);
    expect(screen.queryByRole("article")).toBeNull();
  }
  query(" a/b ");
  expect(screen.getByRole("article")).toHaveTextContent(survey.title);
  fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
  expect(scope).toHaveValue("all");
  expect(search()).toHaveValue("");
});

it("keeps current batch counts in sync across matching records beyond the first page", async () => {
  const archived = {
    ...another, id: "old", activeCollectionBatchId: "b", collectionBatches: [{ id: "a" }, { id: "b" }],
    responses: [{ id: "old-only", quality: "normal", collectionBatchId: "a" }],
  };
  request.mockResolvedValueOnce([
    ...Array.from({ length: 31 }, (_, i) => ({ ...another, id: String(i), title: "回访" + i })),
    { ...survey, title: "回访 D" }, archived,
  ]);
  render(<LiveSurveyLibrary />);
  const count = await screen.findByRole("status", { name: "问卷数量" });
  const filter = screen.getByLabelText("本批次回收情况");
  expect(count).toHaveTextContent("当前批次共 33 份答卷 · 纳入分析 31 份");
  fireEvent.change(filter, { target: { value: "none" } });
  expect(screen.getByRole("article")).toHaveTextContent(archived.title);
  expect(count).toHaveTextContent("当前批次共 0 份答卷");
  fireEvent.change(filter, { target: { value: "with" } });
  query("回访");
  expect(count).toHaveTextContent("匹配 32 / 共 33 个问卷");
  fireEvent.keyDown(search(), { key: "ArrowDown", isComposing: true });
  expect(screen.getByText("回访0")).not.toHaveFocus();
  fireEvent.keyDown(search(), { key: "ArrowDown" });
  expect(screen.getByText("回访0")).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "返回搜索" }));
  expect(search()).toHaveFocus();
  expect(search()).toHaveValue("回访");
  expect(filter).toHaveValue("with");
  query("回访 D");
  expect(count).toHaveTextContent("当前批次共 2 份答卷 · 纳入分析 0 份");
  fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
  expect(filter).toHaveValue("all");
}, 15000);

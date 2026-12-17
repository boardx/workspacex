import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { SurveyResponse, SurveyWorkflowQuestion } from "@repo/contracts/survey";
import { LiveResponseList } from "@/components/survey/live/response-list";
import { surveyResponseCsv } from "@/lib/survey/response-csv";
import { surveyResponseMarkdown } from "@/lib/survey/response-markdown";
import { I18nProvider } from "@/lib/i18n/provider";

const q: SurveyWorkflowQuestion = {
  id: "tools", order: 1, chapterId: "main", type: "multi", title: "常用工具",
  options: ["云盘", "云盘专业版"], config: { optionIds: ["drive", "pro"] }, required: false,
};
const note: SurveyWorkflowQuestion = { ...q, id: "note", order: 2, type: "open", title: "反馈", options: [], config: {} };
const row = (id: string, patch: Partial<SurveyResponse> = {}): SurveyResponse => ({
  id, role: "unused", companySize: "unused", quality: "normal", analysis: "included",
  durationSeconds: Number(id), submittedAt: new Date(2026, 11, Number(id), 23, 59, 59, 999).toISOString(),
  answers: [{ questionId: "tools", value: ["drive"] }, { questionId: "note", value: "需要协作" }],
  ...patch,
});
const responses = [row("1"), row("2", {durationSeconds: 0}), row("3")];
const props = { questions: [q, note], responses, onReview: vi.fn(), busy: false };
const button = (name: string) => screen.getByRole("button", { name });
const change = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const select = (id: string) => screen.queryByRole("checkbox", { name: "选择答卷 " + id });
const advanced = () => fireEvent.click(button("筛选与排序"));
const view = () => fireEvent.click(screen.getAllByRole("button", { name: "查看完整答卷" })[0]!);

async function download(name: string) {
  let file: Blob | undefined;
  vi.stubGlobal("URL", { createObjectURL: (blob: Blob) => { file = blob; return "blob:result"; }, revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  vi.useFakeTimers();
  try {
    await act(async () => { fireEvent.click(button(name)); });
    vi.runOnlyPendingTimers();
  } finally {
    vi.useRealTimers();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file!);
  });
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("filters whole local days including the last millisecond and blocks reversed ranges", () => {
  render(<LiveResponseList {...props} />);
  advanced();
  change("提交起始日", "2026-12-02");
  change("提交截止日", "2026-12-02");
  expect(select("2")).toBeVisible();
  expect(select("1")).toBeNull();
  expect(select("3")).toBeNull();
  change("提交截止日", "2026-12-01");
  expect(screen.getByRole("alert")).toHaveTextContent("日期");
  expect(button("导出 CSV")).toBeDisabled();
  fireEvent.click(button("重置筛选与排序"));
  expect(select("3")).toBeVisible();
});

it("applies inclusive duration limits, including zero, and rejects invalid values", () => {
  render(<LiveResponseList {...props} />);
  advanced();
  change("最长用时（秒）", "0");
  expect(select("2")).toBeVisible();
  expect(select("1")).toBeNull();
  change("最短用时（秒）", "1");
  expect(button("导出 Markdown")).toBeDisabled();
  change("最长用时（秒）", "1");
  expect(select("1")).toBeVisible();
  expect(select("2")).toBeNull();
  change("最短用时（秒）", "-1");
  expect(screen.getByRole("alert")).toHaveTextContent("用时");
});

it("matches a specific question's canonical option ID and historical label, independent of other questions", () => {
  const rows = [row("1"), row("2", {answers: [{ questionId: q.id, value: ["云盘"] }]}),
    row("3", {answers: [{questionId: q.id, value: ["pro"]}, {questionId: "other", value: ["drive"]}]})];
  render(<LiveResponseList {...props} responses={rows} questions={[q, {...q, id:"other"}]} />);
  advanced();
  change("按题筛选", "tools");
  change("指定选项", "drive");
  expect(select("1")).toBeVisible();
  expect(select("2")).toBeVisible();
  expect(select("3")).toBeNull();
});

it("sorts by time and duration without mutating original data and keeps navigation and CSV in sync", async () => {
  render(<LiveResponseList {...props} />);
  advanced();
  const first = () => screen.getAllByRole("checkbox", { name: /选择答卷 / })[0];
  change("答卷排序", "newest");
  expect(first()).toBe(select("3"));
  change("答卷排序", "oldest");
  expect(first()).toBe(select("1"));
  change("答卷排序", "longest");
  expect(first()).toBe(select("3"));
  change("答卷排序", "shortest");
  expect(first()).toBe(select("2"));
  view();
  fireEvent.click(button("下一条答卷"));
  expect(screen.getByRole("region", { name: "答卷详情" })).toHaveTextContent("1 ·");
  const csv = await download("导出 CSV");
  expect(csv.split("\r\n").slice(1, 4).map(line => line.slice(0, 3))).toEqual(['"2"', '"1"', '"3"']);
  expect(responses.map(r => r.id)).toEqual(["1", "2", "3"]);
});

it("jumps to a page, changes page size and clamps a shortened list", () => {
  const rows = Array.from({length: 52}, (_, i) => row(String(i + 1)));
  const result = render(<LiveResponseList {...props} responses={rows} />);
  change("每页条数", "25");
  change("跳至页码", "3");
  fireEvent.click(button("跳转"));
  expect(select("51")).toBeVisible();
  expect(screen.getByText("51–52 / 52")).toBeVisible();
  result.rerender(<LiveResponseList {...props} responses={rows.slice(0, 12)} />);
  expect(select("1")).toBeVisible();
  expect(screen.getByText("1–12 / 12")).toBeVisible();
});

it("selects a filtered snapshot across pages and respects deselection and later arrivals", async () => {
  const rows = Array.from({length: 13}, (_, i) => row(String(i + 1), {quality: i === 1 ? "review" : "normal"}));
  const result = render(<LiveResponseList {...props} responses={rows} />);
  fireEvent.click(button("有效 12"));
  fireEvent.click(button("全选筛选结果（12）"));
  fireEvent.click(select("1")!);
  result.rerender(<LiveResponseList {...props} responses={[...rows, row("14")]} />);
  fireEvent.click(button("下一页"));
  expect(select("13")).toBeChecked();
  expect(select("14")).not.toBeChecked();
  const csv = await download("导出所选 CSV");
  expect(csv.trim().split("\r\n")).toHaveLength(12);
  expect(csv).not.toMatch(/^"(1|2|14)",/m);
});

it("keeps skipped answers out of details, search and both exports without reading hidden attachments", async () => {
  const config = { visibleWhen: [{ questionId: q.id, operator: "includes" as const, value: "pro" }] };
  const fields: SurveyWorkflowQuestion[] = [q, {...note, config}, {...note, id:"f",type:"file",config}, {...note,id:"blank"}];
  const hidden = row("1", {answers: [...row("1").answers,{questionId:"f",value:["hidden-id"]}]});
  render(<LiveResponseList {...props} questions={fields} responses={[hidden]} />);
  view();
  const detail = screen.getByRole("region", { name: "答卷详情" });
  expect(detail).toHaveTextContent("逻辑跳过");
  expect(detail).toHaveTextContent("未填写");
  expect(detail).not.toHaveTextContent("需要协作");
  expect(within(detail).queryByRole("button", { name: /下载附件/ })).toBeNull();
  change("搜索答卷", "需要协作");
  expect(select("1")).toBeNull();
  expect(surveyResponseCsv([hidden],fields,"anonymous")).not.toContain("需要协作");
  const read = vi.fn();
  expect(await surveyResponseMarkdown([hidden],fields,read)).not.toContain("需要协作");
  expect(read).not.toHaveBeenCalled();
});

it("shows keyword context late in a long answer and searches submitter only when identified", () => {
  const rows = [row("1", {submitter:"PrivatePerson", answers:[{questionId:"note",value:"x".repeat(500)+"交付Deadline变更"}]})];
  const result = render(<LiveResponseList {...props} responses={rows} />);
  change("搜索答卷", "deadline");
  expect(screen.getByText("Deadline").tagName).toBe("MARK");
  expect(screen.getByRole("table")).toHaveTextContent("反馈");
  expect(screen.getByRole("table")).toHaveTextContent("交付Deadline变更");
  change("搜索答卷", "privateperson");
  expect(select("1")).toBeNull();
  result.rerender(<LiveResponseList {...props} responses={rows} anonymity="identified" />);
  expect(screen.getByRole("table")).toHaveTextContent("PrivatePerson");
});

it("lets owners choose CSV columns without reintroducing anonymous identifiers or renumbering questions", async () => {
  const fields: SurveyWorkflowQuestion[] = [q, {...note,id:"contact",type:"email",title:"邮箱"}, note];
  render(<I18nProvider initialLocale="en"><LiveResponseList {...props} questions={fields} /></I18nProvider>);
  fireEvent.click(button("CSV settings"));
  expect(screen.queryByRole("checkbox",{name:/邮箱/})).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", {name:"Q1 常用工具"}));
  const csv = await download("Export CSV");
  expect(csv).toContain("Q3 反馈");
  expect(csv).not.toContain("Q1 常用工具");
  expect(csv).not.toContain("邮箱");
  expect(csv).not.toContain("云盘");
});

it("exports optional wide CSV with binary choices, matrix row columns, true blanks and safe cells", async () => {
  const fields: SurveyWorkflowQuestion[] = [q, {...note,id:"grid",title:"协作",type:"matrix_input",config:{rows:[{id:"a",label:"东区"},{id:"b",label:"西区"}]}}];
  const rows = [row("1",{answers:[...row("1").answers,{questionId:"grid",value:{a:"=sum(1,2)"}}]}),row("2",{answers:[]})];
  render(<LiveResponseList {...props} questions={fields} responses={rows} />);
  fireEvent.click(button("CSV 列设置"));
  fireEvent.click(screen.getByRole("checkbox",{name:"分析宽表"}));
  const csv = await download("导出 CSV");
  const [header, first, second] = csv.split("\r\n");
  expect(header).toContain('"Q1 常用工具 · 云盘","Q1 常用工具 · 云盘专业版","Q2 协作 · 东区","Q2 协作 · 西区"');
  expect(first).toContain(`"1","0","'=sum(1,2)",""`);
  expect(second?.endsWith('"","","",""')).toBe(true);
});

it("never broadens the export if a refresh removes checked rows or changes their quality", () => {
  const result = render(<LiveResponseList {...props} />);
  fireEvent.click(button("有效 3"));
  fireEvent.click(select("1")!);
  fireEvent.click(select("2")!);
  result.rerender(<LiveResponseList {...props} responses={responses.slice(1)} />);
  expect(screen.getByText("符合筛选 2 份，导出勾选的 1 份")).toBeVisible();
  result.rerender(<LiveResponseList {...props} responses={[row("2", {quality:"review"}), row("3")]} />);
  expect(button("导出所选 CSV")).toBeDisabled();
  expect(button("导出所选 Markdown")).toBeDisabled();
  expect(screen.getByText(/2 份已勾选的答卷不再符合当前筛选/)).toBeVisible();
  fireEvent.click(button("清除选择"));
  expect(button("导出 CSV")).toBeEnabled();
  expect(screen.getByText("导出全部 1 份匹配答卷")).toBeVisible();
});

it("applies anonymous CSV redaction even when forged field selections bypass the settings UI", () => {
  const fields = (["email", "address", "phone", "file", "signature"] as const)
    .map(type => ({ ...note, title:"column-" + type, id:type, type }));
  const source = row("1", {
    submitter: "private-identity", role: "private-role", companySize: "private-size",
    answers: fields.map(q => ({ questionId: q.id, value: ["private-answer"] })),
  });
  const csv = surveyResponseCsv([source], fields, "anonymous", {wide:true, questionIds:fields.map(q => q.id)});
  expect(csv).not.toMatch(/private-|column-(email|address|phone)|submitter/);
  expect(csv).toContain("column-file (count)");
  expect(csv).toContain("column-signature (count)");
});

it("does not let a duplicate trigger expose stale answers or attachments anywhere in the review flow", async () => {
  const config = { visibleWhen: [{ questionId: q.id, operator: "includes" as const, value: "pro" }] };
  const fields: SurveyWorkflowQuestion[] = [q, { ...note, config }, { ...note, id:"file", type:"file", config }];
  const source = row("1", { answers: [
    { questionId: q.id, value: ["drive"] }, { questionId: q.id, value: ["pro"] },
    { questionId: note.id, value: "冲突分支残值" }, { questionId: "file", value: ["private-file"] },
  ] });
  const original = structuredClone(source);
  render(<LiveResponseList {...props} questions={fields} responses={[source]} />);
  view();
  const detail = screen.getByRole("region", { name: "答卷详情" });
  expect(within(detail).getAllByText("逻辑跳过")).toHaveLength(2);
  expect(detail).not.toHaveTextContent(/云盘|冲突分支残值|private-file/);
  expect(within(detail).queryByRole("button", { name: /下载附件/ })).toBeNull();
  change("搜索答卷", "冲突分支残值");
  expect(select("1")).toBeNull();
  change("搜索答卷", "");
  advanced();
  change("按题筛选", "tools");
  change("指定选项", "pro");
  expect(select("1")).toBeNull();
  const csvData = surveyResponseCsv([source], fields, "anonymous", { wide: true }).split("\r\n")[1]!;
  expect(csvData.endsWith('"","","",""')).toBe(true);
  const read = vi.fn();
  const markdown = await surveyResponseMarkdown([source], fields, read);
  expect(markdown).not.toMatch(/云盘|冲突分支残值|private-file/);
  expect(read).not.toHaveBeenCalled();
  expect(source).toEqual(original);
});

it("gives repeated matrix rows and reserved Other labels distinct wide CSV columns", () => {
  const fields: SurveyWorkflowQuestion[] = [
    { ...q, options: ["other", "other_text"], config: { ...q.config, other: true } },
    { ...note, type: "matrix_input", config: { rows: [
      { id: "a", label: "体验" }, { id: "b", label: "体验" }, { id: "c", label: "体验 (2)" },
    ] } },
  ];
  const source = row("1", { answers: [
    { questionId: q.id, value: ["drive"] },
    { questionId: note.id, value: { a: "好", b: "一般", c: "优秀" } },
  ] });
  const [header, values] = surveyResponseCsv([source], fields, "anonymous", { wide: true }).split("\r\n");
  const keys = header!.split(",");
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys.at(-1)).toBe('"Q2 反馈 · 体验 (2)"');
  expect(values).toContain('"1","0","0","","好","一般","优秀"');
});

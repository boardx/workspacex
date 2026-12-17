import { expect, it } from "vitest";
import {
  compileSurveyReport, createDefaultSurveyReportTemplate,
  type SurveyResponse, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey";
import { surveyCoverage, surveyNpsBreakdown, surveyPercentile, surveyTimeline } from "@/lib/survey/insights";

const tool: SurveyWorkflowQuestion = {
  id: "q", type: "single", chapterId: "c", order: 1, title: "常用工具",
  required: false, options: ["日历", "白板"], config: { optionIds: ["a", "b"] },
};
const note: SurveyWorkflowQuestion = {
  ...tool, id: "note", type: "open", options: [], order: 2, title: "建议",
  config: { visibleWhen: [{ questionId: "q", operator: "equals", value: "a" }] },
};
function row(answers: SurveyResponse["answers"], patch: Partial<SurveyResponse> = {}): SurveyResponse {
  return {
    id: "row", role: "未填写", companySize: "未填写", quality: "normal", analysis: "included",
    submittedAt: "2026-12-07T00:00:00Z", durationSeconds: 1, answers, ...patch,
  };
}
const choice = (value: string) => ({ questionId: "q", value });
const text = (value: string) => ({ questionId: "note", value });

it("counts each valid response exactly once per actual question, suppressing residual and duplicate values", () => {
  const questions = [tool, note, { ...tool, id: "end", type: "page_break" as const }];
  const data = [
    row([choice("a"), text("较早")], {submittedAt: "2026-12-01T09:00:00Z"}),
    row([choice("日历"), text("较新")]),
    row([choice("a"), text("a"), text("b")]),
    row([choice("a"), text("  ")]),
    row([choice("a"), choice("b"), text("不确定的分支")]),
    row([choice("b"), text("已跳过")]),
    row([choice("a"), text("待复核")], {quality: "review"}),
    row([choice("a"), text("已排除")], {analysis: "excluded"}),
  ];
  const original = structuredClone(data);
  const result = surveyCoverage(questions, data);
  expect([...result.keys()]).toEqual(["q", "note"]);
  expect(result.get("q")).toMatchObject({answered: 5, invalid: 1});
  expect(result.get("note")).toEqual({answered: 2, skipped: 2, invalid: 1, missing: 1, numbers: [], texts: ["较新","较早"]});
  expect(data).toEqual(original);
  const report = compileSurveyReport(createDefaultSurveyReportTemplate("测试",questions,data),questions,data);
  expect(report.sections[0]!.blocks[1]!.answerTexts).toHaveLength(2);
});

it("shares legacy multi-select cleanup and duplicate-trigger visibility with the default report", () => {
  const multi = {...tool, type: "multi" as const, config: undefined};
  const data = [row([{questionId:"q",value:["日历","日历","旧选项"]}]),row([{questionId:"q",value:["旧选项"]}])];
  expect(surveyCoverage([multi],data).get("q")).toMatchObject({answered:1,invalid:1});
  expect(createDefaultSurveyReportTemplate("测试",[multi],data.slice(1)).sections[0]!.blocks).toEqual([]);
  const duplicate = [row([choice("b"),choice("a"),text("不可见")])];
  expect(createDefaultSurveyReportTemplate("测试",[tool,note],duplicate).sections[0]!.blocks).toEqual([]);
});

it("uses sorted numeric scale labels and ignores missing, invalid, excluded and pending rows", () => {
  const scale = {...tool, type: "scale" as const, options: ["10","0"]};
  const data = [row([choice("a")]),row([choice("0")]),row([choice("bad")]),row([]),
    row([choice("a")],{quality:"review"}),row([choice("a")],{analysis:"excluded"})];
  expect(surveyCoverage([scale],data).get("q")).toMatchObject({answered:2,invalid:1,missing:1,numbers:[0,10]});
  const email = {...tool,type:"email" as const, options:[],config:{}};
  expect(surveyCoverage([email],[row([choice("a@example.com")])]).get("q")?.texts).toEqual([]);
});

it("computes interpolated quartiles for finite values and leaves empty samples undefined", () => {
  const sorted = [2,6,8,10];
  expect(surveyPercentile(sorted,0.25)).toBe(5);
  expect(surveyPercentile(sorted,0.5)).toBe(7);
  expect(surveyPercentile(sorted,0.75)).toBe(8.5);
  expect(surveyPercentile([],0.5)).toBeUndefined();
  expect(surveyPercentile([-1],0.75)).toBe(-1);
  expect(surveyPercentile([-Number.MAX_VALUE, Number.MAX_VALUE],0.5)).toBe(0);
});

it("uses report NPS boundaries and drops scores outside the scale", () => {
  const scores = [0,6,7,8,9,10,10,11,-1,1.5,NaN];
  expect(surveyNpsBreakdown(scores)).toEqual({promoters:3,passives:2,detractors:2});
  const nps = {...tool,type:"nps" as const,options:[],config:{}};
  const data = scores.map(score => row([choice(String(score))]));
  const report = compileSurveyReport(createDefaultSurveyReportTemplate("NPS",[nps],data),[nps],data);
  expect(report.sections[0]!.blocks[0]!.rows[0]!.value).toBeCloseTo(100/7);
  expect(surveyCoverage([nps],data).get("q")?.numbers).toEqual([0,6,7,8,9,10,10]);
});

it("orders sparse UTC day and Monday buckets and preserves total versus valid counts over the year boundary", () => {
  const data = [
    row([],{submittedAt:"2027-01-04T00:00:00Z"}),
    row([],{submittedAt:"2027-01-03T23:59:59.999Z", quality:"review"}),
    row([],{submittedAt:"2026-12-28T00:00:00Z"}),
    row([],{submittedAt:"2027-01-04T03:00:00+08:00", analysis:"excluded"}),
    row([],{submittedAt:"invalid"}),
  ];
  expect(surveyTimeline(data,"day")).toEqual([
    {date:"2026-12-28",total:1,valid:1}, {date:"2027-01-03",total:2,valid:0}, {date:"2027-01-04",total:1,valid:1},
  ]);
  expect(surveyTimeline(data,"week")).toEqual([{date:"2026-12-28",total:3,valid:1},{date:"2027-01-04",total:1,valid:1}]);
  expect(surveyTimeline([],"week")).toEqual([]);
});

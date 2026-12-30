import { describe, expect, it } from "vitest";
import {
  buildWorkshopReportMarkdown, CloudAidtWorkshopStore, createStarterWorkshop,
  type CloudInterviewRecord,
} from "@/lib/aidt/cloud-aidt-store";

function example(lang = "zh") {
  const ws = createStarterWorkshop();
  ws.engine.lang = lang;
  ws.title = "图书馆\n余座";
  ws.teamName = "青鸟组";
  ws.members = "甲、乙";
  ws.report.generatedAt = "2026-12-29T10:03:07.123+08:00";
  ws.report.facts = { "2.1": "甲负责观察，乙负责复盘", "4.6": "试装了两块屏幕", "5.2": "三位居民独立预约" };
  ws.steps.forEach(step => { step.confirmed = true; });
  ws.steps[0]!.chosen = "减少到馆后才知满座的情况";
  ws.steps[0]!.fields = { 目标用户: "周末读者", 具体场景: "出发去图书馆前", 遇到的问题: "无法看到空位" };
  ws.steps[1]!.fields = { 访谈对象: "林先生", 一句原话: "白跑一趟", 当时情境: "自习区满员", 观察到的行为: "在入口折返" };
  ws.steps[2]!.hmwChoice = "如何提前看到余座？";
  ws.steps[2]!.fields = { 画像名称: "周末学生", 核心需求: "提前获知余座", 核心阻碍: "信息延迟", 期望结果: "避免无效出行" };
  ws.steps[3]!.fields = { 一句话点子: "社区看板：社区看板", 使用过程: "查看余座并预约" };
  ws.steps[4]!.fields = { 原型用途: "验证更新频率", 展示图说明: "入口屏幕:入口屏幕" };
  ws.steps[4]!.selectedPrototypeId = "chosen";
  ws.steps[4]!.prototypeGallery = [
    { id: "chosen", version: 3, dataUrl: "data:image/png;base64,AA==", note: "采用" },
    { id: "unused", version: 4, dataUrl: "data:image/png;base64,AQ==", note: "未采用" },
  ];
  ws.steps[5]!.fields = {
    测试目标: "两分钟内完成预约", 测试计时: "01:46 · 已完成", 现场反馈: "旧版拼接摘要",
    本轮改进: "突出时间戳", 迭代分工: "P0 | 突出时间戳 | 甲 | 周五复测\n\nP1 | 改字号 | 乙 | 下轮",
  };
  ws.steps[5]!.feedbackGrid = { positive: "入口清楚", negative: "看不清更新时间", question: "能锁座吗", newIdea: "增设提醒" };
  return ws;
}

const interview = (name: string, quote: string, behavior: string): CloudInterviewRecord => ({
  id: name, index: 0, interviewee: name, selectedQuote: quote, behavior, context: "",
  transcript: "不应导出逐字稿", quoteOptions: ["不应导出未选引言"],
});

describe("shared AIDT quick report template", () => {
  it("renders the six Chinese chapters with the selected prototype, assignments and named evidence", () => {
    const md = buildWorkshopReportMarkdown(example());
    expect(md).toContain("# 学生设计思维项目报告 · 图书馆 余座");
    expect(md).toContain("青鸟组 · 报告版本 2026-12-29 02:03:07 UTC · 原型 V3 · 已确认设计环节 6 / 6");
    expect(md.match(/^## /gm)).toHaveLength(6);
    expect(md).toContain("### 4.5 测试目标、反馈与改进项");
    expect(md).toContain("### 6.4 再做一次时会保留的方法与改进的做法");
    for (const text of ["小组成员：甲、乙", "甲负责观察，乙负责复盘", "试装了两块屏幕", "三位居民独立预约",
      "减少到馆后才知满座的情况", "出发去图书馆前", "周末读者", "白跑一趟", "在入口折返", "自习区满员",
      "如何提前看到余座？", "提前获知余座", "查看余座并预约", "验证更新频率", "入口屏幕",
      "有效亮点 · 入口清楚", "操作卡点 · 看不清更新时间", "用户疑问 · 能锁座吗", "新点子 · 增设提醒",
      "测试计时 · 01:46 · 已完成", "本轮改进 · 突出时间戳", "复测目标 · 两分钟内完成预约",
      "迭代分工 · P0 | 突出时间戳 | 甲 | 周五复测", "迭代分工 · P1 | 改字号 | 乙 | 下轮"]) {
      expect(md).toContain(text);
    }
    expect(md).not.toMatch(/旧版拼接摘要|社区看板：社区看板|入口屏幕:入口屏幕|data:image|原型 V4|\{[^}]+\}/);
  });

  it("uses the English project report and reads legacy flat feedback when there is no structured grid", () => {
    const ws = example("en-US");
    ws.steps[5]!.feedbackGrid = null;
    ws.steps[5]!.confirmed = false;
    ws.steps[5]!.fields = { 测试发现: "A stale seat count", 优先改进项: "Add a timestamp" };
    const md = buildWorkshopReportMarkdown(ws);
    expect(md).toContain("# Student Design Thinking Project Report · 图书馆 余座");
    expect(md).toContain("Report version 2026-12-29 02:03:07 UTC · Prototype V3 · Confirmed design activities 5 / 6");
    expect(md).toContain("### 3.1 Synthesized User Persona");
    expect(md).toContain("周末学生");
    expect(md).toContain("避免无效出行");
    expect(md).toContain("Team Members: 甲、乙");
    expect(md).toContain("- Feedback · A stale seat count");
    expect(md).toContain("- Proposed improvement · Add a timestamp");
    expect(md).not.toMatch(/\{[^}]+\}/);
  });

  it.each(["zh", "en"])("substitutes only template tokens and keeps attributed observations in %s", lang => {
    const ws = example(lang);
    ws.title = "{feedback}";
    ws.steps[1]!.interviews = [
      interview("小黄", "{title} $& $1", "多次刷手机"),
      { ...interview("小林", "找不到入口", ""), context: "抬头找路" },
      interview("空白记录", "", ""),
    ];
    ws.report.facts = { ...ws.report.facts, z: "最后的备注", "5.3": "{step:0:目标用户}", "x": "   " };
    const md = buildWorkshopReportMarkdown(ws);
    expect(md.split("\n")[0]).toContain("{feedback}");
    const supplement = md.split(lang === "en" ? "## Additional evidence" : "## 补充资料")[1]!;
    expect(supplement).toContain(lang === "en" ? "- Interviewee · 小黄" : "- 受访者 · 小黄");
    expect(supplement).toMatch(/小黄[\s\S]*\{title\} \$& \$1[\s\S]*多次刷手机[\s\S]*小林[\s\S]*找不到入口[\s\S]*抬头找路/);
    expect(supplement).toContain("- 5.3 · {step:0:目标用户}\n- z · 最后的备注");
    expect(supplement).not.toMatch(/- x ·|试装了两块屏幕|三位居民独立预约|甲负责观察/);
    expect(md).not.toMatch(/不应导出|空白记录/);
  });

  it("keeps the older team background and roles separate without duplicating an already attributed interview", () => {
    const ws = example();
    ws.report.facts = { "2.1": "建筑与设计专业", "2.2": "甲负责测试" };
    ws.steps[1]!.interviews = [interview("林先生", "白跑一趟", "在入口折返")];
    const md = buildWorkshopReportMarkdown(ws);
    expect(md).toContain("小组成员：甲、乙\n\n建筑与设计专业");
    expect(md).toContain("### 2.2 成员分工与优势互补\n甲负责测试");
    expect(md).not.toContain("## 补充资料");
  });

  it("does not substitute a seeded persona outcome for a missing test goal", () => {
    const ws = example();
    ws.steps[2]!.fields["期望结果"] = "3步内轻松完成目标并获得安心感";
    delete ws.steps[5]!.fields["测试目标"];
    const store = new CloudAidtWorkshopStore(ws);
    const report = store.generateReport(ws.id)!.report;
    expect(report.source).toBe("template-fast");
    expect(report.markdown).toContain("本轮验证目标为「待补」");
    expect(report.markdown).not.toContain("3步内轻松完成目标");
  });
});

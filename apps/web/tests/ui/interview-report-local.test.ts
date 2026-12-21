import { describe, expect, it } from "vitest";
import { interview } from "@repo/contracts";
import { localAnalysis } from "@/components/itv/studio/deep-local";
import type { Clip, Kind } from "@/components/itv/studio/research";

function clip(person: string, txt: string, extra: Partial<Clip> = {}): Clip {
  return {
    key: person + "-1",
    person,
    actor: person + " · 值班员",
    q: "怎么交接？",
    scope: "common",
    questionId: "handover",
    txt,
    time: "",
    num: 1,
    ...extra,
  };
}

function draft(kind: Kind, clips: Clip[]) {
  const result = localAnalysis(kind, clips, "未命名访谈", "夜间交接");
  expect(interview.StudioReport.parse(result)).toEqual(result);
  expect(interview.studioReportMatchesSources(result, clips)).toBe(true);
  for (const row of result.audit) {
    expect(clips[row.n - 1]?.txt).toContain(row.quote);
  }
  return result;
}

describe("访谈报告的本地初稿", () => {
  it("以可核对的共有题为主，保留原片段序号和不同参与者的原话", () => {
    const result = draft("group", [
      clip("P01", "   "),
      clip("P01", "这条只问了我。", { scope: "personal" }),
      clip("P02", "晚班改用纸质记录。", { note: "内部笔记，不得引用" }),
      clip("P02", "原因是没有网络。"),
      clip("P03", "另一道题。", { questionId: "other" }),
      clip("P04", "白班在系统里签收。"),
    ]);
    expect(result.summaryRefs).toEqual([3, 6]);
    expect(result.title).toBe("夜间交接");
    expect(result.verdict).toContain("晚班改用纸质记录");
    expect(result.verdict).toContain("白班在系统里签收");
    expect(result.audit.find((row) => row.n === 2)?.limit).toContain("专属题");
    expect(JSON.stringify(result)).not.toContain("内部笔记");
    expect(result.auditLead).toContain("1 道共有题");
    expect(result.auditLead).toContain("5 条已确认回答");
    expect(result.options.filter((o) => o.today)).toHaveLength(1);
  });

  it.each([
    clip("P01", "同一人补充回答"),
    clip("P02", "未记录题号", { questionId: undefined }),
    clip("P02", "题号空白", { questionId: " " }),
    clip("P02", "不同题号", { questionId: "new-id" }),
    clip("P02", "已经换题", { q: "谁值班？" }),
    clip("P02", "个人回答", { scope: "personal" }),
    clip("P02", "缺少问题范围", { scope: undefined }),
  ])("不拿「$txt」当跨人同题证据", (other) => {
    const result = draft("group", [clip("P01", "先在系统登记交接。"), other]);
    expect(result.summaryRefs).toHaveLength(1);
    expect(result.auditLead).toContain("0 道共有题");
  });

  it("同题原话相同也不据此宣称形成共识", () => {
    const result = draft("sim", [clip("S01", "建议签收。"), clip("S02", "建议签收。")]);
    expect(result.summaryRefs).toEqual([1, 2]);
    expect(result.tension).toContain("用词一致");
    expect(result.tension).toContain("模拟材料");
    expect(result.verdict).toContain("模拟观点");
    expect(result.verdict.match(/建议签收/g)).toHaveLength(1);
  });

  it("多人访谈优先选择覆盖人数较多的共有题，保留不同来源", () => {
    const clips = [
      clip("P01", "周三。", { questionId: "date", q: "哪天开始？" }),
      clip("P01", "我先查系统。"),
      clip("P02", "上周。", { questionId: "date", q: "哪天开始？" }),
      clip("P02", "我先找当天的班长。"),
      clip("P03", "改用纸质清单。"),
    ];
    const result = draft("group", clips);
    expect(result.auditLead).toContain("2 道共有题");
    expect(result.audit.slice(0, 3).map((row) => row.n)).toEqual(expect.arrayContaining([2, 4, 5]));
    expect(result.summaryRefs.every((n) => clips[n - 1]?.questionId === "handover")).toBe(true);
  });

  it("优先保留反例、专属题和追问，不把追问计为独立样本", () => {
    const clips = Array.from({length: 20}, (_, i) => clip("S01", "第" + i + "次交接。"));
    clips.push(
      clip("S01", "当天除非换班，否则由我登记。"),
      clip("S01", "我在库房。", { scope: "personal" }),
      clip("S01", "经常需要临时调班。", { probe: "谁来调班？", follow: "排班组。" }),
    );
    const result = draft("sim", clips);
    expect(result.audit.map((row) => row.n)).toEqual(expect.arrayContaining([21, 22, 23]));
    expect(result.audit.length).toBeLessThan(clips.length);
    expect(result.auditLead).toContain("1 位数字专家");
    expect(result.tension).toContain("追问");
    expect(result.tension).toContain("同一人");
    expect(result.interviewLead).toContain("真人访谈");
  });

  it("从长回答中摘取连续原文，保留空白和 Unicode 字符", () => {
    const text = "🧑".repeat(2000) + "。那晚我们改用  临时清单。\n" + "交接记录".repeat(300);
    const result = draft("single", [clip("P01", text)]);
    expect(result.audit[0]?.quote).toBe("那晚我们改用  临时清单。");
    expect(result.headline).toContain("替代路径");
    expect(result.probes[0]?.role).toBe("P01");
    expect(result.verdict).not.toContain("模拟");
  });

  it("追问和验证方案取决于实际回答", () => {
    const blocked = draft("single", [clip("P01", "我在签收时卡住了。")]);
    const intent = draft("single", [clip("P01", "我希望下一班主动确认。")]);
    expect(blocked.probes[0]?.ask).not.toBe(intent.probes[0]?.ask);
    expect(blocked.protocol).not.toBe(intent.protocol);
    expect(blocked.overturn).not.toBe(intent.overturn);
    expect(blocked.measures[0]).not.toEqual(intent.measures[0]);
  });

  it("只有含糊短答时先建议补问，不能给出确定判断", () => {
    const result = draft("single", [clip("P01", "不知道。")]);
    expect(result.headline).toContain("补问");
    expect(result.verdict).toContain("不足");
  });

  it("优先核实原话里的反例，不能只摘取可能支持假设的前半句", () => {
    const result = draft("single", [clip("P01", "我建议改用纸质清单。还有个反例，交接时有时需要两地协同。")]);
    expect(result.audit[0]?.quote).toBe("还有个反例，交接时有时需要两地协同。");
    expect(result.headline).toContain("适用边界");
  });

  it("缺少标题、代号和题文时不创建虚构的采访对象或无效字段", () => {
    const result = localAnalysis("single", [clip("", "取决于交接地点。", { q: "" })], "", "");
    expect(interview.StudioReport.parse(result)).toEqual(result);
    expect(result.title).toContain("待确认");
    expect(result.probes[0]?.role).toBe("受访者");
  });

  it("长句聚焦线索所在的分句，保留逐字匹配的原文", () => {
    const txt = "以机器学习工程师的视角，我会先复盘审批流程中的第一次重要选择和最后一步，区分谁做决定、谁承担结果，再核对资料。";
    const result = draft("sim", [clip("S01", txt)]);
    expect(result.audit[0]?.quote).toContain("区分谁做决定");
    expect(txt).toContain(result.audit[0]?.quote);
    expect(result.verdict).not.toContain("的视角");
  });

  it("没有回答时拒绝生成，防止回填示例或无来源的引用", () => {
    expect(() => localAnalysis("sim", [], "主题", "")).toThrow("没有可供分析的回答");
    expect(() => localAnalysis("single", [clip("P01", "  ")], "主题", "")).toThrow(RangeError);
  });
});

it("keeps real qualifications and does not mistake a question mark inside a simulated topic for a sentence break", () => {
  const real = "先确定采购，再核对「发票」是否完整。";
  expect(draft("group", [clip("P01", real)]).verdict).toContain("再核对「发票」是否完整");
  const txt = "以行业顾问的视角，我会先复盘「谁来决定？」中的第一次关键选择，区分谁做决定、谁承担结果。";
  const sim = draft("sim", [clip("S01", txt)]);
  expect(sim.verdict).not.toContain("“」");
  expect(txt).toContain(sim.audit[0]?.quote);
});

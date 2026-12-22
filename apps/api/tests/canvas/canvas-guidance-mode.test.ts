import { parseTemplateText } from "@repo/fabric-markdown/templates";
import { recoverPersonaCanvases, requestsPersonaCanvas } from "../../src/domain/canvas/persona-reply";
/** #3749 B1.2: in `matched` mode only the templates the message names ride in the prompt. */
import { describe, expect, it } from "vitest";
import { canvasGuidanceModeFromEnv, selectGuidanceTemplates } from "../../src/application/agent-run/canvas-template-guidance";
import { buildSystemPrompt, mentionsDiagramIntent } from "../../src/application/agent-run/execute-run";
import { matchCanvasTemplatesInText, mentionsCanvasIntent } from "../../src/domain/canvas/normalize-fence-template-key";

const T = [
  { key: "persona", displayName: "用户画像" }, { key: "swot", displayName: "SWOT 分析" },
  { key: "pestel", displayName: "PESTEL 分析" }, { key: "journey-map", displayName: "用户旅程图" },
];

describe("selectGuidanceTemplates", () => {
  it("all: the whole library regardless of the message", () => {
    expect(selectGuidanceTemplates(T, { mode: "all", text: "分析网址 https://x.y" })).toHaveLength(4);
  });
  it("matched: nothing for a message that is not about a canvas (URL analysis, chat)", () => {
    expect(selectGuidanceTemplates(T, { mode: "matched", text: "分析网址：https://news.cnyes.com/news/id/1 的内容" })).toEqual([]);
    expect(selectGuidanceTemplates(T, { mode: "matched", text: "用一句话介绍你自己" })).toEqual([]);
  });
  it("matched: a bare production verb counts — 「做商业模式画布」 has no 一张/个 (eval regression, R6)", () => {
    expect(selectGuidanceTemplates([{ key: "bmc", displayName: "商业模式画布" }], { mode: "matched", text: "为一款面向高校的 AI 助教产品做商业模式画布" }).map((t) => t.key)).toEqual(["bmc"]);
    expect(selectGuidanceTemplates([...T, { key: "jtbd", displayName: "JTBD" }], { mode: "matched", text: "给大学生求职者出一张 JTBD" }).map((t) => t.key)).toEqual(["jtbd"]);
  });
  it("matched: only the named template (key, display name or alias)", () => {
    expect(selectGuidanceTemplates(T, { mode: "matched", text: "生成一个用户画像：传媒大学教授" }).map((t) => t.key)).toEqual(["persona"]);
    expect(selectGuidanceTemplates(T, { mode: "matched", text: "make a SWOT for a cafe" }).map((t) => t.key)).toEqual(["swot"]);
    expect(selectGuidanceTemplates(T, { mode: "matched", text: "请基于对话用「用户旅程图」（模板 key：journey-map）产出" }).map((t) => t.key)).toEqual(["journey-map"]);
  });
  it("matched: naming a template without asking for one gets nothing (a question, not a request)", () => {
    expect(selectGuidanceTemplates(T, { mode: "matched", text: "解释一下什么是用户画像，两句话" })).toEqual([]);
    expect(selectGuidanceTemplates(T, { mode: "matched", text: "SWOT 分析是什么意思" })).toEqual([]);
    expect(selectGuidanceTemplates(T, { mode: "matched", text: "画布怎么做" })).toEqual([]);
  });
  it("matched: a canvas request that names no template gets the whole library so the model can pick", () => {
    expect(selectGuidanceTemplates(T, { mode: "matched", text: "帮我做一张画布" })).toHaveLength(4);
    expect(selectGuidanceTemplates(T, { mode: "matched", text: "画一张工作坊协作模板" })).toHaveLength(4);
  });
  it("mode comes from KERNEL_CANVAS_GUIDANCE_MODE, default all", () => {
    expect(canvasGuidanceModeFromEnv({} as NodeJS.ProcessEnv)).toBe("all");
    expect(canvasGuidanceModeFromEnv({ KERNEL_CANVAS_GUIDANCE_MODE: "matched" } as NodeJS.ProcessEnv)).toBe("matched");
  });
});

describe("text matchers", () => {
  it("aliases resolve through the same table as fence-key correction", () => {
    expect(matchCanvasTemplatesInText("给我一个 user profile", T)).toEqual(["persona"]);
    expect(mentionsCanvasIntent("做个工作坊模板")).toBe(true);
    expect(mentionsCanvasIntent("读取这个网页")).toBe(false);
  });
  it("diagram intent gates the mermaid rules", () => {
    expect(mentionsDiagramIntent("把 OAuth 流程画出来")).toBe(true);
    expect(mentionsDiagramIntent("用一句话介绍你自己")).toBe(false);
  });
});

describe("buildSystemPrompt visualization option", () => {
  it("default keeps the mermaid guidance (byte-identical for existing callers)", () => {
    expect(buildSystemPrompt("x", [])).toContain("可视化（mermaid 图）");
  });
  it("visualization:false drops it", () => {
    expect(buildSystemPrompt("x", [], null, "full", { visualization: false })).not.toContain("mermaid");
  });
});

describe("#8573 persona canvas delivery", () => {
  const fields = ["角色", "所在区域"];
  const sections = ["用户描述", "需求"];
  const template = { fields, sections };
  const row = (name: string) => [
    "### " + name, "- **角色**：" + name, "- **所在区域：**杭州",
    "- 用户描述：通勤：" + name, "- 需求：缩短通勤时间（推理）",
  ].join("\n");

  it("requires a visible persona and a request for that deliverable", () => {
    expect(requestsPersonaCanvas("生成3个杭州用户画像", T)).toBe(true);
    expect(requestsPersonaCanvas("生成用户画像画布，不要文字列表", T)).toBe(true);
    expect(requestsPersonaCanvas("生成3个杭州用户画像", T.slice(1))).toBe(false);
    for (const input of ["请帮我根据用户画像提炼访谈问题", "生成用户画像和流程图", "什么是用户画像", "如何生成用户画像", "给我解释一下用户画像", "只用文字生成用户画像", "不要生成用户画像", "用户画像", "根据用户画像生成问卷", "生成用户画像和 SWOT", "生成用户画像分析报告"]) {
      expect(requestsPersonaCanvas(input, T), input).toBe(false);
    }
  });

  it("respects explicit English format and negation", () => {
    expect(requestsPersonaCanvas("Create three personas", T)).toBe(true);
    for (const input of [
      "Generate three personas as a plain text list, not a canvas",
      "Create three personas in a table",
      "Create one user persona without a canvas",
      "Don't generate personas",
    ]) expect(requestsPersonaCanvas(input, T), input).toBe(false);
  });

  it("recovers three independent labeled lists with their headings and qualifiers, exactly once", () => {
    const text = ["以下是三个示例", row("甲"), row("乙"), row("丙"), "以上有待验证"].join("\n\n");
    const fixed = recoverPersonaCanvases(text, template);
    const parts = [...fixed.matchAll(/```canvas\n([\s\S]*?)\n```/g)];
    expect(parts).toHaveLength(3);
    for (const [i, name] of ["甲", "乙", "丙"].entries()) {
      const parsed = parseTemplateText(parts[i]![1]!);
      expect(parsed.templateKey).toBe("persona");
      expect(parsed.fields.get("角色")).toBe(name);
      expect(parsed.fields.get("所在区域")).toBe("杭州");
      expect(parsed.sections.get("用户描述")).toEqual(["通勤：" + name]);
      expect(parsed.sections.get("需求")).toEqual(["缩短通勤时间（推理）"]);
      expect(fixed).toContain("### " + name);
    }
    expect(fixed.startsWith("以下是三个示例")).toBe(true);
    expect(fixed.endsWith("以上有待验证")).toBe(true);
    expect(recoverPersonaCanvases(fixed, template)).toBe(fixed);
  });

  it("does not leave bold markup dangling when the value is emphasized", () => {
    expect(recoverPersonaCanvases(row("甲").replace("**角色**：甲", "角色：**甲**"), template))
      .toContain("角色: 甲\n");
  });

  it("does not invent fields, swallow other prose, or transform code samples", () => {
    const differentPeople = "- 用户描述：甲\n- 需求：甲\n\n- 角色：乙\n- 所在区域：杭州";
    const separated = row("甲").replace("- 用户描述", "\n- 用户描述");
    for (const text of [separated, row("甲") + "\n  续行", differentPeople, "信息不足", row("甲").split("\n").slice(0, -1).join("\n"), "```md\n" + row("甲") + "\n```", row("甲").replace("所在区域", "未发布字段")]) {
      expect(recoverPersonaCanvases(text, template)).toBe(text);
    }
  });
});

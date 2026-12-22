import { extractMermaidBlocks } from "@repo/fabric-markdown/markdown";
import { describe, expect, it } from "vitest";
import { completeMaauWorkflow, requestsMaauCanvas } from "../../src/domain/canvas/maau-reply";

const published = [{ key: "maau", displayName: "MAAU 画布" }, { key: "persona", displayName: "用户画像" }];
const canvas = [
  "```canvas", "模板: maau", "MAAU 名称: 置业顾问", "## 人与 Agent 分工",
  "- 数据Agent：整理房源 #blue", "- 顾问（人）：核对推荐 #pink",
  "## 工作流 Workflow", "- 自动：数据Agent整理清单 #blue", "- 数据Agent → 顾问：提交建议",
  "- 人工确认：顾问核对预算 #pink", "## 上下文 Context", "- 资料", "```",
].join("\n");

describe("MAAU workflow", () => {
  it.each(["生成赣州房地产的MAAU", "生成maau 模板", "帮我制作 MAAU 画布和流程图", "Create an MAAU canvas", "生成MAAUCanvas"])(
    "recognizes %s only with a published MAAU template", input => {
      expect(requestsMaauCanvas(input, published)).toBe(true);
      expect(requestsMaauCanvas(input, [])).toBe(false);
    },
  );
  it.each([
    "什么是 MAAU 画布", "按 MAAU 生成用户画像", "基于 MAAU 生成报告", "生成MAAU，不要流程图",
    "只生成 MAAU 主画布", "生成MAAU 纯文字", "生成 MAAU 估值报告", "Generate MAAU without a sequence diagram",
    "用表格生成MAAU", "帮我写 MAAU 宣传语", "生成关于 MAAU 的常见问题", "Create MAAU as a table",
  ])("does not force two diagrams for %s", input => {
    expect(requestsMaauCanvas(input, published)).toBe(false);
  });
  it("retains 负责人 and pink roles and never converts an unknown recipient into a self-message", () => {
    const original = canvas.replaceAll("顾问（人）", "业务负责人")
      .replace("→ 顾问", "→ 业务负责人").replace("顾问核对预算", "业务负责人核对预算")
      .replace("## 上下文", "- 数据Agent提交给客户\n## 上下文");
    const sequence = extractMermaidBlocks(completeMaauWorkflow(original))[1]!.code;
    expect(sequence).toContain("participant P2 as 业务负责人");
    expect(sequence).toContain("P1-->>P2: 数据Agent → 业务负责人");
    expect(sequence).toContain("Note over P2: 人工确认：业务负责人核对预算");
    expect(sequence).toContain("Note over P1,P2: 数据Agent提交给客户");
  });
  it("places one diagram immediately after the canvas, keeping role names, steps and review notes", () => {
    const result = completeMaauWorkflow(canvas + "\n\n附注");
    const blocks = extractMermaidBlocks(result);
    expect(blocks.map(b => b.lang)).toEqual(["canvas", "mermaid"]);
    expect(result.startsWith(canvas)).toBe(true);
    expect(result.endsWith("\n\n附注")).toBe(true);
    const sequence = blocks[1]!.code;
    expect(sequence).toContain("sequenceDiagram");
    expect(sequence).toContain("autonumber");
    expect(sequence).toContain("participant P1 as 数据Agent");
    expect(sequence).toContain("participant P2 as 顾问（人）");
    expect(sequence).toMatch(/P1->>P1: .*整理清单\n\s*P1-->>P2: .*提交建议\n\s*Note over P2: 人工确认：顾问核对预算/);
    expect(sequence).not.toMatch(/#blue|#pink|资料/);
    expect(completeMaauWorkflow(result)).toBe(result);
  });
  it("can show unlabeled steps without assigning a person, and keeps note text out of Mermaid syntax", () => {
    const solo = "~~~canvas\r\n模板：maau\r\n## 工作流\r\n- 提交资料; click X <b>\r\n- 人工确认：复核资料\r\n~~~";
    const code = extractMermaidBlocks(completeMaauWorkflow(solo))[1]!.code;
    expect(code).toContain("提交资料");
    expect(code).toContain("人工确认：复核资料");
    expect(code).not.toMatch(/[;<>]/);
  });
  it("preserves original paired replies, partial output and unrelated content", () => {
    const pair = canvas + "\n\n~~~mermaid\n%% 说明\nsequenceDiagram\n  A->>B: 自定义\n~~~";
    for (const text of [pair, canvas.slice(0, -3), canvas.replace("maau", "persona"), canvas.replace("工作流 Workflow", "用户 User"), "正文"]) {
      expect(completeMaauWorkflow(text)).toBe(text);
    }
  });
});

import * as React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { researchReportDocument, researchReportMarkdown } from "@/lib/research-report-document";
import { researchReportPreview } from "@/lib/research-report-preview";
import { GuidedResearchReportDocument } from "@/components/research-studio/guided-research-report-document";
import { GuidedResearchReportPreview } from "@/components/research-studio/guided-research-report-preview";
import { ResearchPrototypeReport } from "@/components/research-studio/research-prototype-report";
import { runtimeFixture } from "../guided-runtime-fixture";
const runtime = runtimeFixture("report");
const uuid = "550e8400-e29b-41d4-a716-446655440000";
const sources = [{ ...runtime.sources[0]!, id: uuid }, { ...runtime.sources[0]!, id: "second", title: "Secondary", url: "https://example.org/second" }];
describe("formal research report", () => {
  it("renders subsection anchor targets used by the report workspace table of contents", () => {
    const doc = researchReportDocument({ title: "欧洲储能市场进入研究", summary: "核心判断", sections: [{ sectionId: "o1", body: "### 准入要求\n\n核实并网", sourceIds: [] }] }, sources, runtime.outline);
    const { container } = render(<ResearchPrototypeReport document={doc} sources={0} disabled={false} onRegenerate={() => undefined} />);
    expect(container.querySelector("#research-report-section-0-subsection-0")).toHaveTextContent("准入要求");
  });
  it("renders a numbered reading document and exports the same ordered synthesis and references", () => {
    const doc = researchReportDocument({ title: "欧洲储能市场进入研究", summary: "核心判断[[source:second]]", introduction: `覆盖2026年欧洲市场，交叉核验政策[[${uuid}]]`, sections: [{ sectionId: "o1", body: `### 准入要求\n\n- 核实并网[${uuid}]\n\n### 执行风险\n\n需验证周期`, sourceIds: [uuid] }], conclusion: "优先开展试点[[source:second]]" }, sources, runtime.outline);
    render(<GuidedResearchReportDocument document={doc} />);
    const reader = screen.getByTestId("research-report-document");
    expect(reader).toHaveClass("xl:grid-cols-[12rem_minmax(0,1fr)]");
    expect(screen.getByRole("heading", { name: "欧洲储能市场进入研究" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "1. 政策章节" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "研究范围与方法" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "综合结论" })).toBeInTheDocument();
    const toc = within(screen.getByRole("navigation", { name: "报告目录" }));
    expect(toc.getByRole("link", { name: "1. 政策章节" })).toHaveAttribute("href", "#research-report-section-0");
    expect(toc.getByRole("link", { name: "准入要求" })).toHaveAttribute("href", "#research-report-section-0-subsection-0");
    expect(toc.getByRole("link", { name: "执行风险" })).toHaveAttribute("href", "#research-report-section-0-subsection-1");
    expect(screen.getAllByTestId("research-inline-citation").map((link) => link.textContent)).toEqual(["1", "2", "2", "1"]);
    expect(reader).not.toHaveTextContent(uuid);
    const markdown = researchReportMarkdown(doc);
    expect(markdown).toContain("## 执行摘要\n\n核心判断[^1]");
    expect(markdown).toContain("## 研究范围与方法");
    expect(markdown).toContain("## 1. 政策章节");
    expect(markdown).toContain("## 综合结论\n\n优先开展试点[^1]");
    expect(markdown).toContain("[^2]: [Official policy]");
    expect(markdown).not.toContain(uuid);
  });
  it("shows the research topic as a draft title and never equates received chapters with completion", () => {
    const state = { ...runtime, report: null, progress: { stage: "synthesizing" as const, completed: 0, total: 1 }, reportCheckpoint: { basis: "basis", chapters: runtime.report!.sections }, reportStream: { requestId: "request", sequence: 1, status: "streaming" as const, text: JSON.stringify({ sections: runtime.report!.sections }) } };
    render(<GuidedResearchReportPreview state={state} />);
    expect(screen.getByRole("heading", { name: runtime.brief.topic })).toBeInTheDocument();
    expect(screen.queryByText("草稿", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByTestId("research-report-preview-text")).not.toHaveTextContent("草稿");
    expect(screen.getByTestId("research-report-validation-status")).toHaveTextContent("已保存 1 / 1 个章节。章节核验状态见生成过程；报告尚未完成");
    expect(screen.getByText("当前阶段：综合研究结论")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /完成/ })).not.toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole("button", { name: "更多操作" }), { button: 0, ctrlKey: false });
    expect(screen.queryByRole("menuitem", { name: "下载 Word" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成 Word" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成 PDF" })).not.toBeInTheDocument();
    expect(screen.queryByText(/当前导出为未完成草稿/)).not.toBeInTheDocument();
  });
  it("parses streamed introduction and conclusion and redacts pending unknown identifiers", () => {
    const preview = researchReportPreview('{"sections":[],"introduction":"范围与方法","conclusion":"建议开展试点');
    expect(preview.introduction).toBe("范围与方法"); expect(preview.conclusion).toBe("建议开展试点");
    const doc = researchReportDocument({ ...preview, summary: "已知[S1]，未知[[550e8400-e29b-41d4-a716-446655440099]]，未收完[[550e8400" }, sources, runtime.outline, { provisional: true, aliases: [{ alias: "S1", sourceId: uuid }] });
    expect(doc.references).toHaveLength(1); expect(doc.unresolvedReferences).toBe(2);
    expect(doc.summary).not.toContain("550e8400");
    const final = researchReportDocument({ title: "Report", summary: "未知[[550e8400-e29b-41d4-a716-446655440099]]", sections: [] }, sources, runtime.outline);
    expect(final.summary).toBe("未知〔来源不可用〕");
  });
});

it("shows the latest durable saved count from progress while retaining the checkpoint", () => {
  const state = { ...runtime, report: null, reportSavedChapterCount: 3,
    outline: Array.from({ length: 4 }, (_, i) => ({ ...runtime.outline[0]!, id: `chapter-${i}` })),
    reportCheckpoint: { basis: "same-attempt", chapters: runtime.report!.sections },
    reportStream: { requestId: "r", sequence: 1, status: "streaming" as const, text: JSON.stringify({ sections: runtime.report!.sections }) } };
  render(<GuidedResearchReportPreview state={state} />);
  expect(screen.getByTestId("research-report-validation-status")).toHaveTextContent("已保存 3 / 4 个章节");
  expect(screen.getByTestId("research-report-validation-status")).toHaveTextContent("报告尚未完成");
});

it("navigates enabled export actions and returns focus to the disclosure", () => {
  render(<ResearchPrototypeReport document={{title: "阅读", summary: "摘要", sections: [], references: []}}
    sources={0} disabled={false} onRegenerate={() => undefined}
    fileActions={<><button>PDF</button><button disabled>Word</button><button>Markdown</button></>} />);
  const trigger = screen.getByText("导出");
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  expect(screen.getByText("PDF")).toHaveFocus();
  fireEvent.keyDown(screen.getByText("PDF"), { key: "ArrowDown" });
  expect(screen.getByText("Markdown")).toHaveFocus();
  fireEvent.click(screen.getByLabelText("关闭导出选项"));
  expect(trigger).toHaveFocus();
  expect(trigger.closest("details")).not.toHaveAttribute("open");
});

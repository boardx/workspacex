import * as React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { citationHref, reportSectionHeadings, researchReportCharacterCount, researchReportDocument, researchReportMarkdown } from "@/lib/research-report-document";
import { research as C } from "@repo/contracts";
import { GuidedResearchReportDocument } from "@/components/research-studio/guided-research-report-document";
import { GuidedResearchReportPreview } from "@/components/research-studio/guided-research-report-preview";
import { ResearchReportArticle } from "@/components/research-studio/research-prototype-report";
import { runtimeFixture } from "../guided-runtime-fixture";
const runtime = runtimeFixture("report");
const source = runtime.sources[0]!;
const sources = [source,
  { ...source, id: "alias", url: "https://EXAMPLE.org:443/policy#details", title: "Same document" },
  { ...source, id: "second", url: "https://example.org/second", title: "Second source" },
  { ...source, id: "excluded", url: "https://example.org/excluded", decision: "excluded" as const },
  { ...source, id: "pending", url: "https://example.org/pending", decision: "pending" as const },
  { ...source, id: "unsafe", url: "javascript:alert(1)" },
];
describe("research chapter document", () => {
  it("keeps sparse reference numbers, original links and matching domains in the reader", () => {
    const references = [
      { number: 3, title: "政策公报", url: "https://www.example.org/policy#fees" },
      { number: 7, title: "地区统计", url: "https://data.example.org/annual" },
    ];
    const summary = references.map(({ number }) => `[${number}](${citationHref(number)})`).join(" ");
    render(<ResearchReportArticle document={{ title: "研究报告", summary, sections: [], references }} />);
    const entries = within(screen.getByTestId("research-report-references")).getAllByRole("listitem");
    const citations = screen.getAllByTestId("research-inline-citation");
    expect(entries).toHaveLength(2);
    expect(citations).toHaveLength(2);
    references.forEach(({ number, title, url }, index) => {
      const domain = index === 0 ? "example.org" : "data.example.org";
      const entry = entries[index]!;
      const link = within(entry).getByRole("link", { name: title });
      expect(entry).toHaveAttribute("value", String(number));
      expect(within(link).getByText(domain)).toBeVisible();
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link).toHaveAttribute("title", "在新标签页打开《" + title + "》");
      expect(link).toHaveAttribute("href", url);
      expect(citations[index]).toHaveTextContent(String(number));
      expect(citations[index]).toHaveAttribute("href", url);
      expect(citations[index]).toHaveAttribute("title", title + " (" + domain + ")");
    });
  });

  it("keeps invalid references readable without linking them or repeating a URL-only title", () => {
    const url = "https://data.example.org/table";
    const references = [
      { number: 1, title: "已失效的来源", url: "invalid" },
      { number: 2, title: url, url },
    ];
    render(<ResearchReportArticle document={{ title: "研究报告", summary: "", sections: [], references }} />);
    const list = within(screen.getByTestId("research-report-references"));
    expect(list.getByText("已失效的来源")).toBeVisible();
    expect(list.getAllByRole("link")).toHaveLength(1);
    expect(list.getByRole("link", { name: url })).toHaveTextContent(/^https:\/\/data\.example\.org\/table$/);
  });

  it.each(["Node.js 运行时", "Node.js runtime"])("names and localizes saved legacy draft framing (%s)", (topic) => {
    const brief = { ...runtime.brief, topic, goal: "", focus: "" };
    const zh = C.guidedResearchReportFraming({ topic: "主题", goal: "", focus: "" });
    const en = C.guidedResearchReportFraming({ topic: "Topic", goal: "", focus: "" });
    const original = { title: "尚未验证的研究草稿 / Unverified research draft", summary: zh.summary + en.summary, introduction: zh.introduction + en.introduction, conclusion: zh.conclusion + en.conclusion, sections: [{ sectionId: "o1", body: "Preserved evidence [[source:source1]]", sourceIds: ["source1"] }] };
    const document = researchReportDocument(original, sources, runtime.outline, { brief });
    const framing = C.guidedResearchReportFraming(brief);
    expect(document).toMatchObject({ title: framing.title, summary: framing.summary, introduction: framing.introduction, conclusion: framing.conclusion });
    const { container } = render(<GuidedResearchReportDocument document={document} provisional />);
    expect(within(container).getByRole("heading", { name: framing.headings.summary })).toBeInTheDocument();
    expect(within(container).getByRole("heading", { name: framing.headings.introduction })).toBeInTheDocument();
    // Contents is interface chrome; canonical report headings and export remain source-language content.
    expect(within(container).getByRole("heading", { name: "目录" })).toBeInTheDocument();
    expect(document.headings!.contents).toBe(framing.headings.contents);
    const markdown = researchReportMarkdown(document);
    expect(markdown).toContain(`## ${framing.headings.summary}`);
    expect(markdown).toContain(`## ${framing.headings.conclusion}`);
    expect(document.sections[0]!.body).toContain("Preserved evidence");
    expect(document.references).toHaveLength(1);
    const gapReport = { ...original, sections: [{ sectionId: "o1", body: zh.gap + en.gap, sourceIds: [] }] };
    expect(researchReportDocument(gapReport, sources, runtime.outline, { brief }).sections[0]!.body).toBe(framing.gap);
    const longGap = { ...gapReport, sections: [{ sectionId: "o1", body: `待核实问题 / Unanswered question: Q…[问题摘录，余文省略 / remainder omitted]\n\n${zh.gap + en.gap}`, sourceIds: [] }] };
    expect(researchReportDocument(longGap, sources, runtime.outline, { brief }).sections[0]!.body).toBe(`${framing.questionPrefix}Q${framing.omitted}\n\n${framing.gap}`);
    expect(original.title).toContain("Unverified research draft");
    const authored = { ...original, title: "My named report", summary: "Authored summary" };
    expect(researchReportDocument(authored, sources, runtime.outline, { brief })).toMatchObject({ title: authored.title, summary: authored.summary });
  });
  it("numbers first appearance in reader order and shares a number across normalized duplicate URLs", () => {
    const document = researchReportDocument({ title: "报告", summary: "摘要[[source:second]]", sections: [{ sectionId: "o1", body: "结论[[source:source1]]，补充[[source:alias]]。再述[[source:second]]", sourceIds: ["source1", "alias", "second"] }] }, sources, runtime.outline);
    expect(document.references.map((item) => [item.number, item.url])).toEqual([[1, "https://example.org/second"], [2, "https://example.org/policy"]]);
    render(<GuidedResearchReportDocument document={document} />);
    expect(screen.getAllByTestId("research-inline-citation").map((link) => link.textContent)).toEqual(["1", "2", "2", "1"]);
    expect(screen.getAllByTestId("research-inline-citation").every((link) => link.parentElement?.tagName === "SUP")).toBe(true);
    expect(within(screen.getByTestId("research-report-references")).getAllByRole("listitem")).toHaveLength(2);
  });
  it("renders rich Markdown headings, lists and a table without rendering model HTML or unsafe links", () => {
    const document = researchReportDocument({ title: "Report", summary: "", sections: [{ sectionId: "o1", body: '### 核心分析\n\n- **政策变化**[[source:source1]]\n- 第二项\n\n| 国家 | 机会 |\n| --- | --- |\n| 德国 | 增长 |\n\n<script>alert(1)</script>\n\n[危险](javascript:alert)\n\n<img src=x onerror=alert(1)>', sourceIds: ["source1"] }] }, sources, runtime.outline);
    const { container } = render(<GuidedResearchReportDocument document={document} />);
    expect(screen.getByRole("heading", { name: "核心分析" })).toBeInTheDocument();
    expect(screen.getByRole("table")).toHaveTextContent("德国");
    expect(container.querySelector("strong")).toHaveTextContent("政策变化");
    expect(container.querySelectorAll("script,img")).toHaveLength(0);
    expect(screen.getByText("危险").closest("a")).toBeNull();
  });
  it("preserves citation syntax in code examples without adding unused references", () => {
    const body = '正文[[source:source1]]\n\n`[[source:second]]`\n\n```text\n[[source:second]]\n```\n\n~~~text\n[[source:second]]\n~~~';
    const document = researchReportDocument({ title: "Report", summary: "", sections: [{ sectionId: "o1", body }] }, sources, runtime.outline);
    expect(document.references).toHaveLength(1);
    render(<GuidedResearchReportDocument document={document} />);
    expect(screen.getAllByTestId("research-inline-citation")).toHaveLength(1);
    expect(screen.getAllByText("[[source:second]]")).toHaveLength(3);
    expect(researchReportMarkdown(document)).toContain('`[[source:second]]`');
  });
  it("never links unknown, excluded, pending, or unsafe source markers", () => {
    const document = researchReportDocument({ title: "Report", summary: "[[source:excluded]][[source:pending]][[source:unsafe]][[source:missing]]", sections: [] }, sources, runtime.outline);
    expect(document.references).toHaveLength(0);
    render(<GuidedResearchReportDocument document={document} />);
    expect(screen.queryByTestId("research-inline-citation")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link").every((link) => link.getAttribute("href")?.startsWith("#"))).toBe(true);
    expect(screen.getByText(/Source unavailable/)).toBeInTheDocument();
  });
  it("keeps legacy section source IDs as superscripts and exports the exact same numbering", () => {
    const document = researchReportDocument({ title: "报告", summary: "摘要", sections: [{ sectionId: "o1", body: "旧版结论", sourceIds: ["source1", "alias", "excluded", "second"] }] }, sources, runtime.outline);
    render(<GuidedResearchReportDocument document={document} />);
    expect(screen.getAllByTestId("research-inline-citation").map((link) => link.textContent)).toEqual(["1", "2"]);
    const markdown = researchReportMarkdown(document, true);
    expect(markdown).toContain("本节来源 [^1] [^2]");
    expect(markdown).toContain("[^1]: [Official policy](<https://example.org/policy>)");
    expect(markdown).toContain("[^2]: [Second source](<https://example.org/second>)");
    expect(markdown).not.toContain("证据可能存在缺口");
    expect(markdown).not.toContain("excluded");
  });
  it("keeps runtime diagnostics outside the document and Markdown without removing substantive limitations", () => {
    const document = researchReportDocument({ title: "正文标题", summary: "摘要正文", introduction: "研究方法", conclusion: "结论正文", sections: [{ sectionId: "o1", body: "样本覆盖不足是本研究的实际限制。[[source:source1]]" }] }, sources, runtime.outline);
    render(<GuidedResearchReportDocument document={document} provisional limitations="runtime evidence warning" validationNotice={<p>QUALITY_GATE_FAILED</p>} />);
    const article = screen.getByTestId("research-report-preview-text");
    expect(article).toHaveTextContent("样本覆盖不足是本研究的实际限制。");
    expect(article).not.toHaveTextContent(/runtime evidence warning|QUALITY_GATE_FAILED|草稿|内容仍在生成|待最终校验/);
    expect(screen.queryByText("草稿")).not.toBeInTheDocument();
    const markdown = researchReportMarkdown(document, true, 3);
    expect(markdown).toContain("样本覆盖不足是本研究的实际限制。");
    expect(markdown).toContain("结论正文");
    expect(markdown).not.toMatch(/本报告基于已有来源生成|批证据包含未通过校验|runtime evidence warning|QUALITY_GATE_FAILED/);
  });
  it("restores streamed chapters before synthesis and keeps provisional references separate from final controls", () => {
    const state = { ...runtime, report: null, reportStream: { requestId: "req", sequence: 9, status: "streaming" as const, text: '{"sections":[{"sectionId":"o1","body":"### 已生成章节\\n\\n结论[[source:source1]]","sourceIds":["source1"]}],"title":"研究报告","summary":"正在综合' } };
    render(<GuidedResearchReportPreview state={state} />);
    expect(screen.getByRole("heading", { name: "已生成章节" })).toBeInTheDocument();
    expect(screen.getByText("正在综合")).toBeInTheDocument();
    expect(screen.getByTestId("research-report-validation-status")).toHaveTextContent("已显示 1 个章节，保存状态正在同步");
    expect(screen.getByTestId("research-report-validation-status")).toHaveTextContent("尚未完成");
    expect(screen.getByTestId("research-inline-citation")).toHaveAttribute("href", source.url);
    expect(screen.getByTestId("research-report-preview")).toHaveAttribute("aria-busy", "true");
    fireEvent.pointerDown(screen.getByRole("button", { name: "更多操作" }), { button: 0, ctrlKey: false });
    expect(screen.queryByRole("menuitem", { name: "下载 Word" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成 Word" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成 PDF" })).not.toBeInTheDocument();
    expect(screen.queryByText("草稿")).not.toBeInTheDocument();
    expect(screen.getByTestId("research-report-preview-text")).not.toHaveTextContent("草稿");
  });
});

it("counts referenced footnotes and omits unpublished headings and nested definitions", () => {
  const base = "Body.";
  const unused = "> [^unused]: Hidden content";
  expect(researchReportCharacterCount(base + "\n\n" + unused)).toBe(researchReportCharacterCount(base));
  expect(researchReportCharacterCount("A[^n]\n\n[^n]: Note")).toBe(5);
  expect(reportSectionHeadings("[^n]:\n    ## Hidden\n\n## Published")).toEqual([{ index: 0, title: "Published" }]);
});

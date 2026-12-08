import { RESEARCH_MARKDOWN_ERROR_TEXT } from "./research-markdown-error-text";
import type {
  GuidedResearchBrief,
  GuidedResearchDirection,
  GuidedResearchOutlineSection,
  GuidedResearchReport,
  GuidedResearchSource,
  GuidedResearchTask,
  GuidedResearchRuntimeDraft,
} from "./guided-research-api";

type MarkdownNode = "brief" | "directions" | "outline" | "research" | "report";
type Evidence = { questionId: string; sectionId: string; sourceId: string; quote: string; relevance: "direct" | "context" };

export type GuidedResearchMarkdownProvenance = {
  sourceIds: string[];
  citationIds: string[];
};

export type GuidedResearchMarkdownDocument = {
  node: MarkdownNode;
  title: string;
  markdown: string;
  provenance: GuidedResearchMarkdownProvenance;
  draft: GuidedResearchRuntimeDraft;
};

export type GuidedResearchMarkdownInput =
  | { node: "brief"; brief: Pick<GuidedResearchBrief, "topic" | "goal" | "timeRange" | "region" | "focus"> }
  | { node: "directions"; directions: GuidedResearchDirection[] }
  | { node: "outline"; outline: GuidedResearchOutlineSection[] }
  | { node: "research"; brief: Pick<GuidedResearchBrief, "topic">; tasks: GuidedResearchTask[]; sources: GuidedResearchSource[]; evidence: Evidence[] }
  | { node: "report"; report: GuidedResearchReport };

export type GuidedResearchMarkdownError = {
  code: "required_heading" | "immutable_provenance" | "immutable_citation";
  heading?: string;
  message: string;
};

export type GuidedResearchMarkdownParseResult =
  | { ok: true; draft: GuidedResearchRuntimeDraft }
  | { ok: false; markdown: string; errors: GuidedResearchMarkdownError[] };

export type GuidedResearchMarkdownParseInput = {
  document: GuidedResearchMarkdownDocument;
  markdown: string;
};

const briefHeadings = ["研究主题", "研究目标", "时间与地区", "重点关注"] as const;

export function researchPlanTitle(title: string): string {
  return title.replace(/^\s*(?:(?:第\s*)?[一二三四五六七八九十百千万]+\s*[.、．)）:]\s*|\d+\s*(?:[、．)）]|:(?!\d))\s*|\d+\s*\.\s+)/, "").trim() || title.trim();
}

export function researchQuestionsForTitle(title: string, language: "English" | "Chinese" = "Chinese"): string[] {
  if (language === "English") return [`What key facts, drivers and actionable conclusions are relevant to “${researchPlanTitle(title)}”?`];
  return [`「${researchPlanTitle(title)}」有哪些关键事实、影响因素和可执行结论？`];
}

/** Only new items derive questions; existing research design remains untouched. */
export function prepareResearchOutline(items: GuidedResearchOutlineSection[], original: GuidedResearchOutlineSection[], language: "English" | "Chinese" = "Chinese"): GuidedResearchOutlineSection[] {
  return items.map((item) => {
    const saved = original.find((entry) => entry.id === item.id);
    return { ...item, questions: saved ? item.questions : researchQuestionsForTitle(item.title, language),
      ...(item.subsections ? { subsections: item.subsections.map((sub) => ({ ...sub,
        questions: saved?.subsections?.some((entry) => entry.id === sub.id) ? sub.questions : researchQuestionsForTitle(sub.title, language),
      })) } : {}),
    };
  });
}

function section(markdown: string, heading: string): string | null {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = markdown.match(new RegExp(`(?:^|\\n)## ${escaped}\\s*\\n([\\s\\S]*?)(?=\\n## |$)`));
  return match?.[1]?.trim() || null;
}

function sourceIds(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(/\[source:([^\]]+)\]/g)].map((match) => match[1]!))].sort();
}

function citationIds(markdown: string): string[] {
  return [...markdown.matchAll(/\[\[source:([^\]]+)\]\]/g)].map((match) => match[1]!).sort();
}

function sameIds(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function serializeGuidedResearchMarkdown(input: GuidedResearchMarkdownInput): GuidedResearchMarkdownDocument {
  if (input.node === "brief") {
    const { brief } = input;
    return {
      node: "brief",
      title: "研究需求",
      markdown: `# 研究需求\n\n## 研究主题\n${brief.topic}\n\n## 研究目标\n${brief.goal}\n\n## 时间与地区\n时间范围：${brief.timeRange}\n研究地区：${brief.region}\n\n## 重点关注\n${brief.focus}`,
      provenance: { sourceIds: [], citationIds: [] },
      draft: { node: "brief", value: brief },
    };
  }

  if (input.node === "directions") {
    const directions = input.directions
      .slice()
      .sort((left, right) => left.order - right.order)
      .map((item, index) => `## ${index + 1}. ${item.title}${item.enabled ? "" : "（未纳入）"}\n${item.description}${item.decisionQuestions?.length ? `\n\n### 决策问题\n${item.decisionQuestions.map((question) => `- ${question}`).join("\n")}` : ""}${item.hypotheses?.length ? `\n\n### 待验证假设\n${item.hypotheses.map((hypothesis) => `- ${hypothesis}`).join("\n")}` : ""}`)
      .join("\n\n");
    return {
      node: "directions",
      title: "研究主题",
      markdown: `# 研究主题\n\n${directions || "暂无已生成的研究主题"}`,
      provenance: { sourceIds: [], citationIds: [] },
      draft: { node: "directions", value: input.directions },
    };
  }

  if (input.node === "outline") {
    const sections = input.outline
      .slice()
      .sort((left, right) => left.order - right.order)
      .map((item, index) => `## ${index + 1}. ${researchPlanTitle(item.title)}${item.enabled ? "" : "（未纳入）"}\n${item.objective ? `目标：${item.objective}\n\n` : ""}### 核心问题\n${item.questions.map((question) => `- ${question}`).join("\n")}${item.analysisApproach ? `\n\n### 分析方法\n${item.analysisApproach}` : ""}${item.expectedOutput ? `\n\n### 预期产出\n${item.expectedOutput}` : ""}${item.subsections?.length ? `\n\n### 子章节\n${item.subsections.map((section) => `- ${section.title}：${section.questions.join("；")}`).join("\n")}` : ""}`)
      .join("\n\n");
    return {
      node: "outline",
      title: "研究计划",
      markdown: `# 研究计划\n\n${sections || "暂无已生成的研究计划"}`,
      provenance: { sourceIds: [], citationIds: [] },
      draft: { node: "outline", value: input.outline },
    };
  }

  if (input.node === "research") {
    const sourceIds = input.sources.map((item) => item.id).sort();
    const evidenceLines = input.evidence.map((item) => `- [source:${item.sourceId}] ${item.quote}`).join("\n") || "- 暂无已验证证据";
    const taskLines = input.tasks.map((task) => `- ${task.status === "succeeded" ? "已完成" : task.status === "failed" ? "失败" : "进行中"}：${task.query}`).join("\n") || "- 暂无检索任务";
    return {
      node: "research",
      title: "资料研究",
      markdown: `# 资料研究\n\n## 研究主题\n${input.brief.topic}\n\n## 研究任务\n${taskLines}\n\n## 已验证证据\n${evidenceLines}\n\n## 来源决策\n${input.sources.map((source) => `- [source:${source.id}] ${source.decision === "accepted" ? "采纳" : source.decision === "excluded" ? "排除" : "待定"}`).join("\n") || "- 暂无来源"}\n\n## 研究者笔记\n`,
      provenance: { sourceIds, citationIds: [] },
      draft: { node: "research", value: input.sources.map((source) => ({ id: source.id, decision: source.decision })) },
    };
  }

  const sections = input.report.sections.map((item) => `## ${item.sectionId}\n${item.body}`).join("\n\n");
  const markdown = `# ${input.report.title}\n\n## 执行摘要\n${input.report.summary}\n\n## 引言\n${input.report.introduction ?? ""}\n\n${sections}\n\n## 结论\n${input.report.conclusion ?? ""}`;
  return {
    node: "report",
    title: input.report.title,
    markdown,
    provenance: { sourceIds: [], citationIds: citationIds(markdown) },
    draft: { node: "report", value: input.report },
  };
}

export function parseGuidedResearchMarkdown(input: GuidedResearchMarkdownParseInput): GuidedResearchMarkdownParseResult {
  const { document, markdown } = input;
  if (document.node === "research" && !sameIds(sourceIds(markdown), document.provenance.sourceIds)) {
    return { ok: false, markdown, errors: [{ code: "immutable_provenance", message: RESEARCH_MARKDOWN_ERROR_TEXT.immutable_provenance }] };
  }
  if (document.node === "report" && !sameIds(citationIds(markdown), document.provenance.citationIds)) {
    return { ok: false, markdown, errors: [{ code: "immutable_citation", message: RESEARCH_MARKDOWN_ERROR_TEXT.immutable_citation }] };
  }
  if (document.node === "directions" && document.draft.node === "directions") {
    const entries = [...markdown.matchAll(/^## \d+\. (.*?)(（未纳入）)?\n([\s\S]*?)(?=^## \d+\.|(?![\s\S]))/gm)];
    if (entries.length !== document.draft.value.length) return { ok: false, markdown, errors: [{ code: "required_heading", message: "研究主题必须保留全部编号章节。" }] };
    return { ok: true, draft: { node: "directions", value: document.draft.value.map((item, index) => {
      const entry = entries[index]!;
      return { ...item, title: entry[1]!.trim(), enabled: !entry[2], description: entry[3]!.split(/\n\n### /)[0]!.trim() };
    }) } };
  }
  if (document.node === "outline" && document.draft.node === "outline") {
    const entries = [...markdown.matchAll(/^## \d+\. (.*?)(（未纳入）)?\n([\s\S]*?)(?=^## \d+\.|(?![\s\S]))/gm)];
    if (entries.length !== document.draft.value.length) return { ok: false, markdown, errors: [{ code: "required_heading", message: "研究计划必须保留全部编号章节。" }] };
    return { ok: true, draft: { node: "outline", value: document.draft.value.map((item, index) => {
      const entry = entries[index]!; const body = entry[3]!;
      const questions = body.match(/### 核心问题\n([\s\S]*?)(?=\n### |$)/)?.[1]?.split("\n").filter((line) => line.startsWith("- ")).map((line) => line.slice(2).trim()).filter(Boolean) ?? [];
      const headingBody = (heading: string) => body.match(new RegExp(`### ${heading}\\n([\\s\\S]*?)(?=\\n### |$)`))?.[1]?.trim();
      const subsectionLines = headingBody("子章节")?.split("\n").filter((line) => line.startsWith("- ")) ?? [];
      const subsections = item.subsections?.map((subsection, subsectionIndex) => {
        const line = subsectionLines[subsectionIndex]?.slice(2).trim();
        if (!line) return subsection;
        const separator = line.indexOf("：");
        if (separator < 0) return { ...subsection, title: line };
        return { ...subsection, title: line.slice(0, separator).trim(), questions: line.slice(separator + 1).split("；").map((question) => question.trim()).filter(Boolean) };
      });
      return { ...item, title: entry[1]!.trim(), enabled: !entry[2], objective: body.match(/^目标：(.*)$/m)?.[1]?.trim() || item.objective, questions,
        analysisApproach: headingBody("分析方法") ?? item.analysisApproach,
        expectedOutput: headingBody("预期产出") ?? item.expectedOutput,
        ...(subsections ? { subsections } : {}) };
    }) } };
  }
  if (document.node === "research" && document.draft.node === "research") {
    const decisions = new Map([...markdown.matchAll(/^- \[source:([^\]]+)\] (采纳|排除|待定)$/gm)].map((match) => [match[1]!, match[2] === "采纳" ? "accepted" : match[2] === "排除" ? "excluded" : "pending"] as const));
    if (decisions.size !== document.draft.value.length) return { ok: false, markdown, errors: [{ code: "required_heading", message: "来源决策必须保留每个已验证来源。" }] };
    return { ok: true, draft: { node: "research", value: document.draft.value.map((item) => ({ ...item, decision: decisions.get(item.id) ?? item.decision })) } };
  }
  if (document.node === "report" && document.draft.node === "report") {
    const title = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
    const summary = section(markdown, "执行摘要");
    if (!title || !summary) return { ok: false, markdown, errors: [{ code: "required_heading", message: "报告必须保留标题与执行摘要。" }] };
    return { ok: true, draft: { node: "report", value: { ...document.draft.value, title, summary, introduction: section(markdown, "引言") ?? document.draft.value.introduction, conclusion: section(markdown, "结论") ?? document.draft.value.conclusion, sections: document.draft.value.sections.map((item) => ({ ...item, body: section(markdown, item.sectionId) ?? item.body })) } } };
  }

  const values = Object.fromEntries(briefHeadings.map((heading) => [heading, section(markdown, heading)]));
  const missing = briefHeadings.filter((heading) => !values[heading]);
  if (missing.length) {
    return {
      ok: false,
      markdown,
      errors: missing.map((heading) => ({ code: "required_heading", heading, message: `缺少必填章节：${heading}` })),
    };
  }
  const timeframe = values["时间与地区"]!;
  const timeMatch = timeframe.match(/^时间范围：(.*)$/m);
  const regionMatch = timeframe.match(/^研究地区：(.*)$/m);
  const timeRange = timeMatch ? timeMatch[1]!.trim() : undefined;
  const region = regionMatch ? regionMatch[1]!.trim() : undefined;
  if (timeRange === undefined || region === undefined) {
    return { ok: false, markdown, errors: [{ code: "required_heading", heading: "时间与地区", message: "时间与地区必须包含时间范围和研究地区。" }] };
  }
  return {
    ok: true,
    draft: {
      node: "brief",
      value: {
        topic: values["研究主题"]!,
        goal: values["研究目标"]!,
        timeRange,
        region,
        focus: values["重点关注"]!,
      },
    },
  };
}

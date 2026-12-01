import remarkParse from "remark-parse";
import { unified } from "unified";
const parser = unified().use(remarkParse);
type RootContent = ReturnType<typeof parser.parse>["children"][number];
type PhrasingContent = Extract<RootContent, { type: "heading" }>["children"][number];

export const AIDT_REPORT_CHAPTERS = ["项目背景", "团队介绍", "用户与问题", "项目过程", "成果与影响", "团队反思"] as const;

function plain(node: PhrasingContent): string {
  if ("value" in node) return node.value;
  return "children" in node ? node.children.map(plain).join("") : "";
}

/** Headings in code blocks, table-of-contents lists and empty sections cannot confirm a report. */
export function hasAidtReportChapters(markdown: string) {
  const root = parser.parse(markdown);
  let index = 0, body = false;
  for (const node of root.children) {
    if (node.type !== "heading") {
      if (index > 0 && node.type !== "thematicBreak" && node.type !== "html") body = true;
      continue;
    }
    const title = node.children.map(plain).join("").trim().replace(/^(?:第\s*)?[一二三四五六0-9]+\s*(?:章\s*)?[、.．:：)）\s-]*/u, "");
    const chapter = AIDT_REPORT_CHAPTERS.findIndex(name => title === name || title.startsWith(name + "（") || title.startsWith(name + " ·"));
    if (chapter < 0) continue;
    if (chapter !== index || (index > 0 && !body)) return false;
    index++;
    body = false;
  }
  return index === AIDT_REPORT_CHAPTERS.length && body;
}

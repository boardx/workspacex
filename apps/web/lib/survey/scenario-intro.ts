import type { SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";

export const scenarioDescriptions = {
  "digital-collaboration":
    "从战略治理、流程协同、知识共享、数据能力与工具体验评估组织数字协作。建议由不同部门成员分别填写。",
  "team-health":
    "围绕目标共识、心理安全、工作负荷、沟通与成长评估团队体验，不用于评价个人绩效。",
  "project-review":
    "复盘项目目标、交付质量、沟通、风险与后续改进。适合客户与项目成员填写，并按实际参与情况解释结果。",
  "tool-satisfaction":
    "识别工具使用频率、易用性、可靠性和改进优先级，结合实际任务场景评价工具价值。",
  "meeting-feedback":
    "会后快速收集目标、内容、参与和行动项反馈，适合持续改进例会或工作坊。",
  "knowledge-governance":
    "评估知识获取、沉淀、复用、质量与治理责任，形成基于成员体验的知识管理改进依据。",
} as const;

// Built-in surveys store their introduction in the first question's description.
// Match only the unedited copy so custom question help stays with its question.
export function scenarioIntroduction(first: SurveyWorkflowQuestion | undefined): string | undefined {
  if (!first?.config?.description) return undefined;
  const source = first.provenance;
  if (source && source.source !== "template") return undefined;
  for (const [id, text] of Object.entries(scenarioDescriptions)) {
    if (first.id !== `${id}-q1` || first.config.description !== text) continue;
    if (source?.sourceId && source.sourceId !== `builtin-survey-${id}` && source.sourceId !== `builtin-tpl-${id}`) return undefined;
    return text;
  }
  return undefined;
}

import type { SurveyPublishBlocker } from "@repo/contracts/survey";
import {
  isSurveyPageElement,
  type SurveyWorkflowQuestion,
} from "@repo/contracts/survey-question-types";

export type PublishReadinessAssessment = {
  questionCount: number;
  estimatedSeconds: number | null;
  requiredCount: number;
  recommendations: Array<SurveyPublishBlocker & { label: string }>;
};

export const SURVEY_PUBLISH_RECOMMENDATIONS: Record<SurveyPublishBlocker["code"], string> = {
  QUESTIONS_EMPTY: "添加至少一道可回答的问题",
  QUESTION_CONFIG_INVALID: "修复题目配置",
  QUESTION_OPTIONS_EMPTY: "为选项题补充可选择的答案",
  MAPPING_INCOMPLETE: "将题目映射到报告章节",
  LEADING_QUESTION: "改用中性的题目措辞",
  LOGIC_INVALID: "修复条件显示或跳转规则",
};

export function assessPublishReadiness({
  questions,
  blockers,
}: {
  questions: SurveyWorkflowQuestion[];
  blockers: SurveyPublishBlocker[];
}): PublishReadinessAssessment {
  const answerable = questions.filter((question) => !isSurveyPageElement(question));
  const seconds = answerable.reduce((total, question) => {
    if (question.type.startsWith("matrix_")) return total + 45;
    if (question.type === "ranking" || question.type === "allocation") return total + 35;
    return total + 20;
  }, 0);
  return {
    questionCount: answerable.length,
    requiredCount: answerable.filter(question => question.required).length,
    estimatedSeconds: seconds || null,
    recommendations: blockers.map((blocker) => ({ ...blocker, label: SURVEY_PUBLISH_RECOMMENDATIONS[blocker.code] })),
  };
}

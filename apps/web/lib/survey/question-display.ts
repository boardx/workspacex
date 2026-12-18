import {
  createSurveyQuestion, SURVEY_QUESTION_PRESETS,
  type SurveyQuestionType, type SurveyQuestionPreset,
} from "@repo/contracts/survey-question-types";
import type { MessageKey, MessageParams } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
type Translate = (key: MessageKey, params?: MessageParams) => string;
export type DisplayType = SurveyQuestionType | SurveyQuestionPreset;
export function surveyQuestionTypeLabel(type: DisplayType, t: Translate): string {
  return t(`survey.design.type.${type}.label`);
}
export function surveyQuestionTypeDescription(type: DisplayType, t: Translate): string {
  return t(`survey.design.type.${type}.description`);
}
function isPreset(type: DisplayType): type is SurveyQuestionPreset {
  return Object.prototype.hasOwnProperty.call(SURVEY_QUESTION_PRESETS, type);
}
/** Called only by explicit creation actions, never by render or a locale effect. */
export function createDisplaySurveyQuestion(type: DisplayType, id: string, order: number, locale: Locale, t: Translate) {
  if (isPreset(type)) {
    const question = createSurveyQuestion(SURVEY_QUESTION_PRESETS[type], id, order);
    question.title = t(`survey.design.preset.${type}`);
    if (type === "payment") {
      question.options = (["wechat", "alipay", "card", "cash", "other"] as const).map(key =>
        t(`survey.design.payment.${key}`));
      question.config = { preset: type, optionIds: question.options.map((_, i) => `${id}-option-${i + 1}`) };
    } else if (type === "amount") {
      question.config = { preset: type, min: 0, unit: locale === "en" ? "CNY" : "元" };
    } else if (type === "percentage") {
      question.config = { preset: type, min: 0, max: 100, unit: "%" };
    } else {
      question.config = { preset: type, maxLength: 2048 };
    }
    return question;
  }
  const question = createSurveyQuestion(type, id, order);
  if (locale !== "en") return question;
  question.title = surveyQuestionTypeLabel(type, t);
  if (question.options.length && type !== "scale" && type !== "matrix_scale") {
    question.options = question.options.map((_, index) => t("survey.design.defaultOption", { index: index + 1 }));
  }
  if (question.config?.rows) question.config.rows = question.config.rows.map((row, index) => ({ ...row, label: t("survey.design.defaultItem", { index: index + 1 }) }));
  if (type === "multiple_text" && question.config?.fields) question.config.fields = question.config.fields.map((field, index) => ({ ...field, label: t("survey.design.defaultField", { index: index + 1 }) }));
  if (type === "address" && question.config?.fields) {
    const labels = [t("survey.design.defaultProvince"), t("survey.design.defaultCity"), t("survey.design.defaultAddress")];
    question.config.fields = question.config.fields.map((field, index) => ({ ...field, label: labels[index]! }));
  }
  if (question.config?.cascadePaths) question.config.cascadePaths = [
    [t("survey.design.defaultRegion", { index: 1 }), t("survey.design.defaultCityNumber", { index: 1 })],
    [t("survey.design.defaultRegion", { index: 1 }), t("survey.design.defaultCityNumber", { index: 2 })],
    [t("survey.design.defaultRegion", { index: 2 }), t("survey.design.defaultCityNumber", { index: 3 })],
  ];
  return question;
}

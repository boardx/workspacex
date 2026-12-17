import type { SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";

/** A warning based on the declared field type, never a guarantee about free text. */
export function mayIdentifyParticipant(question: SurveyWorkflowQuestion) {
  return ["email", "phone", "address", "signature", "file"].includes(question.type);
}

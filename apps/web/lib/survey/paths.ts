export type SurveyDestination = "import" | "design" | "publish" | "responses" | "report" | "template";

export function surveyPath(id: string, destination: SurveyDestination, mode?: "ai"): string {
  return `/studio/survey/${encodeURIComponent(id)}/${destination}${mode ? "?mode=ai" : ""}`;
}

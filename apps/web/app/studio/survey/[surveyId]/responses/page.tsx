import { LiveSurveyWorkspace } from "@/components/survey/live/survey-workspace";

export default function SurveyResponsesPage({ params, searchParams }: { params: { surveyId: string }; searchParams: { projectId?: string; mode?: string } }) {
  return <LiveSurveyWorkspace surveyId={params.surveyId} initialStep="responses" creationMode={searchParams.mode === "ai" ? "ai" : undefined} projectId={searchParams.projectId ?? null} />;
}

import { LiveSurveyWorkspace } from "@/components/survey/live/survey-workspace";

export default function SurveyTemplatePage({ params, searchParams }: { params: { surveyId: string }; searchParams: { projectId?: string; mode?: string } }) {
  return <LiveSurveyWorkspace surveyId={params.surveyId} initialStep="template" creationMode={searchParams.mode === "ai" ? searchParams.mode : undefined} projectId={searchParams.projectId ?? null} />;
}

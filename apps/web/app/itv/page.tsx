import { AppShell } from "@/components/shell/app-shell";
import { InterviewStudioHome } from "@/components/itv/interview-studio-home";

/** 历史访谈与专家库共用入口，创建和继续访谈保留项目范围。 */
export default function ItvPage({
  searchParams,
}: {
  searchParams: {
    tab?: string;
    fromInterview?: string;
    create?: string;
    preview?: string;
    projectId?: string;
  };
}) {
  return (
    <AppShell previewRole={null}>
      <InterviewStudioHome
        fromInterview={searchParams.fromInterview}
        initialTab={searchParams.tab === "experts" ? "experts" : "history"}
        initialCreateOpen={searchParams.create === "1"}
        includeMockPreviews={searchParams.preview === "mock"}
        projectId={searchParams.projectId ?? null}
      />
    </AppShell>
  );
}

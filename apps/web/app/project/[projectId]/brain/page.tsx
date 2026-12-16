import { AppShell } from "@/components/shell/app-shell";
import { ProjectBrainWorkspace } from "@/components/project/project-brain/project-brain-workspace";

/**
 * Fullscreen Project Brain v1.0 A1 physical canvas and 6-view consulting workspace route.
 */
export default function ProjectBrainPage({
  params,
}: {
  params: { projectId: string };
}) {
  return (
    <AppShell fullscreen previewRole={null}>
      <ProjectBrainWorkspace projectId={params.projectId} />
    </AppShell>
  );
}

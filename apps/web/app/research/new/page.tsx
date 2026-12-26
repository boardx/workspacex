import { ResearchNewRoute } from "@/components/research-studio/research-new-route";
import { AppShell } from "@/components/shell/app-shell";

export const dynamic = "force-dynamic";

export default function NewResearchPage() {
  return <AppShell previewRole={null} fullscreen><ResearchNewRoute /></AppShell>;
}

import { AppShell } from "@/components/shell/app-shell";
import { ConsultingHubScreen } from "@/components/consulting/consulting-hub-screen";

export default function ConsultingPage() {
  return (
    <AppShell previewRole={null}>
      <ConsultingHubScreen />
    </AppShell>
  );
}

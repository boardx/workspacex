import { AppShell } from "@/components/shell/app-shell";
import { Local3DWorkbench } from "@/components/design-loop/three-d/workbench";

export default function Local3DPage() {
  return (
    <AppShell previewRole={null}>
      <Local3DWorkbench />
    </AppShell>
  );
}

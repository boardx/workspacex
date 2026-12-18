import { AppShell } from "@/components/shell/app-shell";
import type { AdminScope } from "@/lib/admin-nav-metadata";
import { AdminNav } from "./admin-nav";
import { ManagementDirectory } from "./management-directory";

export function ManagementHome({ scope }: { scope: AdminScope }) {
  return (
    <AppShell management previewRole={null} left={<AdminNav active={null} scope={scope} />}>
      <ManagementDirectory scope={scope} />
    </AppShell>
  );
}

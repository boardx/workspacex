import { AppShell } from "@/components/shell/app-shell";
import { BrainScreen } from "@/components/brain/brain-screen";
import { OrganizationMemoryScreen } from "@/components/brain/organization-memory";
import { resolvePreviewRole } from "@/lib/identity";

export default function BrainPage({ searchParams }: { searchParams: { as?: string; tab?: string } }) {
  const previewRole = resolvePreviewRole(searchParams.as);
  return (
    <AppShell previewRole={previewRole}>
      {searchParams.tab === "organization" ? <OrganizationMemoryScreen /> : <BrainScreen />}
    </AppShell>
  );
}

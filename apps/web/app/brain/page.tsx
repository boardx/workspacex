import { AppShell } from "@/components/shell/app-shell";
import { BrainScreen } from "@/components/brain/brain-screen";
import { OrganizationMemoryScreen } from "@/components/brain/organization-memory";
import { resolvePreviewRole } from "@/lib/identity";

export default function BrainPage({ searchParams }: { searchParams: { as?: string; tab?: string; claim?: string; setup?: string; brief?: string } }) {
  const previewRole = resolvePreviewRole(searchParams.as);
  const initialTab =
    searchParams.tab === "sessions" ||
    searchParams.tab === "my-projects" ||
    searchParams.tab === "shared" ||
    searchParams.tab === "edge"
      ? searchParams.tab
      : "personal";
  return (
    <AppShell previewRole={previewRole}>
      {searchParams.tab === "organization" ? (
        <OrganizationMemoryScreen setup={searchParams.setup === "1"} claimId={typeof searchParams.claim === "string" ? searchParams.claim : undefined} />
      ) : (
        <BrainScreen initialTab={initialTab} openWeeklyBrief={searchParams.brief === "1"} />
      )}
    </AppShell>
  );
}

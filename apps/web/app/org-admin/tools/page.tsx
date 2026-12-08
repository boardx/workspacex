import { OrganizationToolsScreen } from "@/components/org-admin/organization-tools-screen";

export default function OrganizationToolsPage({
  searchParams,
}: {
  searchParams: { capabilityCategory?: string | string[]; skillId?: string | string[] };
}) {
  const { capabilityCategory, skillId } = searchParams;
  return (
    <OrganizationToolsScreen
      category={typeof capabilityCategory === "string" ? capabilityCategory : undefined}
      skillId={typeof skillId === "string" ? skillId : undefined}
    />
  );
}

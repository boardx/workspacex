import { redirect } from "next/navigation";

export default function LegacyToolsPage({
  searchParams,
}: {
  searchParams: { capabilityCategory?: string | string[]; skillId?: string | string[] };
}) {
  const query = new URLSearchParams();
  for (const key of ["capabilityCategory", "skillId"] as const) {
    const value = searchParams[key];
    if (typeof value === "string" && value) query.set(key, value);
  }
  redirect(query.size ? `/org-admin/tools?${query}` : "/org-admin/tools");
}

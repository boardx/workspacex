import type { AdminModuleMeta, AdminScope } from "@/lib/admin-nav-metadata";
import { adminNavigationEn, adminNavigationZhCN } from "@/lib/i18n/namespaces/admin-navigation";

const normalized = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s/-]+/g, "");

export function matchesModule(item: AdminModuleMeta, scope: AdminScope, query: string, extra: string[] = []) {
  if (!query.trim()) return true;
  const name = `adminNavigation.item.${item.key}` as const;
  const category = scope === "platform" ? "adminNavigation.platform" : "adminNavigation.org";
  const fields = [item.href, adminNavigationZhCN[name], adminNavigationEn[name],
    adminNavigationZhCN[category], adminNavigationEn[category], ...extra].map(normalized);
  return query.trim().split(/\s+/).map(normalized).every(term => fields.some(field => field.includes(term)));
}

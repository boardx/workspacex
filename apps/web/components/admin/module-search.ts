import type { AdminNavGroup } from "@/lib/admin-nav-metadata";
import { adminNavigationEn, adminNavigationGroupKeys, adminNavigationZhCN } from "@/lib/i18n/namespaces/admin-navigation";

const normalized = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s/-]+/g, "");

/** Search only the groups authorized by the caller. Stable ties keep scope and navigation order. */
export function searchModules(groups: AdminNavGroup[], query: string) {
  const entries = groups.flatMap(({ group, scope, items }) => items.map(item => ({ ...item, group, scope })));
  const raw = query.normalize("NFKC").trim().toLowerCase();
  // Treat pasted URLs only as search terms. Destinations always come from the authorized menu.
  let path = raw;
  if (/^https?:\/\//.test(raw)) {
    try { path = new URL(raw).pathname; } catch { return []; }
  } else if (raw.startsWith("/")) path = raw.split(/[?#]/)[0] ?? raw;
  const text = path.startsWith("/") ? path.replace(/\/+$/, "") : path;
  if (!text) return raw ? [] : entries;

  const terms = text.split(/\s+/).map(term => term.includes("/") ? term : normalized(term));
  const titleQuery = normalized(text);
  return entries.flatMap(item => {
    const name = `adminNavigation.item.${item.key}` as const;
    const description = `adminNavigation.description.${item.key}` as const;
    const scope = item.scope === "platform" ? "adminNavigation.platform" : "adminNavigation.org";
    const groupKey = adminNavigationGroupKeys[item.group];
    const titles = [adminNavigationZhCN[name], adminNavigationEn[name]].map(normalized);
    const details = [adminNavigationZhCN, adminNavigationEn].flatMap(messages => [
      messages[scope], groupKey ? messages[groupKey] : item.group, messages[description],
    ]);
    const fields = [...titles, ...[item.href, ...details].map(normalized)];
    // Preserve path separators so /admin/members cannot match /platform-admin/members.
    const matches = terms.every(term => term.includes("/")
      ? item.href.includes(term)
      : fields.some(field => field.includes(term)));
    if (!matches) return [];

    const rank = item.href === text ? 0 : titles.includes(titleQuery) ? 1 : 2;
    return [{ item, rank }];
  }).sort((a, b) => a.rank - b.rank).map(result => result.item);
}

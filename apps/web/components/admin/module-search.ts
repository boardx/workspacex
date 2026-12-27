import { ADMIN_SCOPE_META, type AdminNavGroup, type AdminModuleKey } from "@/lib/admin-nav-metadata";
import { adminNavigationEn, adminNavigationGroupKeys, adminNavigationZhCN } from "@/lib/i18n/namespaces/admin-navigation";

const normalized = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s/-]+/g, "");

const aliases: Partial<Record<AdminModuleKey, string[]>> = {
  "org-agent": ["智能体目录"], agent: ["智能体目录"],
  "org-skill": ["技能目录"], skill: ["技能目录"],
  "org-members": ["组织成员", "成员管理"], platform: ["平台成员管理"],
};

/** Search only the groups authorized by the caller. Stable ties keep scope and navigation order. */
export function searchModules(groups: AdminNavGroup[], query: string) {
  const entries = groups.flatMap(({ group, scope, items }) => items.map(item => ({ ...item, group, scope })));
  const raw = query.normalize("NFKC").trim().toLowerCase();
  // Treat pasted URLs only as search terms. Destinations always come from the authorized menu.
  let path = raw;
  if (/^https?:\/\//.test(raw)) {
    try { path = new URL(raw).pathname; } catch { return []; }
  } else if (raw.includes("/")) {
    path = raw.split(/[?#]/)[0] ?? raw;
    if (/^[a-z-]+\//.test(path)) path = "/" + path;
  }
  const text = path.startsWith("/") ? path.replace(/\/+$/, "") : path;
  if (!text) return raw ? [] : entries;

  // Directory roots include modules whose canonical link lives under a legacy prefix.
  const directory = entries.filter(item => ADMIN_SCOPE_META[item.scope].rootHref === text);
  if (directory.length) return directory;
  const exact = entries.filter(item => item.href === text);
  if (exact.length) return exact;

  const terms = text.split(/\s+/).map(term => term.includes("/") ? term : normalized(term));
  const titleQuery = normalized(text);
  if (!titleQuery || terms.includes("")) return [];
  return entries.flatMap(item => {
    const name = `adminNavigation.item.${item.key}` as const;
    const description = `adminNavigation.description.${item.key}` as const;
    const scope = item.scope === "platform" ? "adminNavigation.platform" : "adminNavigation.org";
    const groupKey = adminNavigationGroupKeys[item.group];
    const titles = [adminNavigationZhCN[name], adminNavigationEn[name]].map(normalized);
    const details = [adminNavigationZhCN, adminNavigationEn].flatMap(messages => [
      messages[scope], messages[item.scope === "platform" ? "navigation.platform-admin" : "navigation.admin"],
      groupKey ? messages[groupKey] : item.group, messages[description],
    ]);
    const fields = [...titles, ...[item.href, ...details, ...(aliases[item.key] ?? [])].map(normalized)];
    // Preserve path separators so /admin/members cannot match /platform-admin/members.
    const matches = terms.every(term => term.includes("/")
      ? item.href.includes(term)
      : fields.some(field => field.includes(term)));
    if (!matches) return [];

    const rank = titles.includes(titleQuery) ? 0 : titles.some(title => title.includes(titleQuery)) ? 1 : 2;
    return [{ item, rank }];
  }).sort((a, b) => a.rank - b.rank).map(result => result.item);
}

"use client";
import * as React from "react";
import { X } from "lucide-react";
import { PLATFORM_CATALOG_ORG_ID } from "@repo/contracts/ai-catalog-admin";
import { listPlatformOrganizations, type OrganizationList, type OrganizationRow } from "@/lib/live-platform-organizations";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type CatalogTarget = Pick<OrganizationRow, "orgId" | "name">;

export function CatalogOrganizationPicker({
  value,
  onChange,
}: {
  value: CatalogTarget[];
  onChange: (targets: CatalogTarget[]) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = React.useState("");
  const [cursor, setCursor] = React.useState<string>();
  const [page, setPage] = React.useState<OrganizationList>();
  const [error, setError] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [retry, setRetry] = React.useState(0);
  const selected = new Set(value.map(org => org.orgId));
  const remove = (orgId: string) => onChange(value.filter(org => org.orgId !== orgId));

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    const timer = window.setTimeout(() => {
      void listPlatformOrganizations(query.trim(), cursor).then(
        result => {
          if (!active) return;
          setPage(previous => {
            const organizations = new Map((cursor ? previous?.organizations : [])?.map(org => [org.orgId, org]));
            for (const org of result.organizations) {
              if (org.orgId !== PLATFORM_CATALOG_ORG_ID) organizations.set(org.orgId, org);
            }
            return {
              organizations: [...organizations.values()],
              nextCursor: result.nextCursor === cursor ? null : result.nextCursor,
            };
          });
        },
        () => { if (active) setError(true); },
      ).finally(() => { if (active) setLoading(false); });
    }, query && !cursor ? 250 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, cursor, retry]);

  return (
    <fieldset className="min-w-0 basis-full space-y-2 text-13">
      <legend className="font-medium">
        {t("aiCatalog.selectedOrgs")} ({value.length})
      </legend>
      {value.length > 0 && (
        <div className="flex max-h-32 flex-wrap gap-1 overflow-auto">
          {value.map(({ orgId, name }) => (
            <Button key={orgId} type="button" variant="secondary" size="sm" title={orgId}
              className="max-w-full" aria-label={t("aiCatalog.removeOrg", { name, id: orgId })}
              onClick={() => remove(orgId)}>
              <span className="truncate">{name}</span><X aria-hidden className="size-3 shrink-0" />
            </Button>
          ))}
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])}>{t("aiCatalog.clearTargets")}</Button>
        </div>
      )}
      <Input type="search" maxLength={200} aria-label={t("aiCatalog.organizationSearch")}
        placeholder={t("aiCatalog.organizationSearch")} value={query}
        onChange={event => {
          setQuery(event.target.value);
          setCursor(undefined);
          setPage(undefined);
        }} />
      {page && page.organizations.length > 0 && (
        <div className="max-h-60 divide-y overflow-auto rounded-control border">
          {page.organizations.map(({ orgId, name }) => (
            <label className="flex cursor-pointer items-center gap-2 p-2" key={orgId}>
              <input type="checkbox" value={orgId} checked={selected.has(orgId)}
                onChange={event => event.target.checked ? onChange([...value, { orgId, name }]) : remove(orgId)} />
              <span className="min-w-0 break-all">
                {name}<span className="block text-12 text-muted-foreground">{orgId}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      {loading && <p role="status" className="text-muted-foreground">{t("aiCatalog.loadingOrgs")}</p>}
      {!loading && !error && !page?.organizations.length && <p role="status">{t("aiCatalog.noOrganizations")}</p>}
      {!error && page?.nextCursor && (
        <Button type="button" variant="outline" disabled={loading} onClick={() => setCursor(page.nextCursor ?? undefined)}>
          {t("aiCatalog.moreOrganizations")}
        </Button>
      )}
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          {t("aiCatalog.failed")}
          <Button type="button" variant="outline" onClick={() => setRetry(n => n + 1)}>{t("adminCommon.retry")}</Button>
        </div>
      )}
    </fieldset>
  );
}

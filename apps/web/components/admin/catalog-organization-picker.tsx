"use client";
import * as React from "react";
import { PLATFORM_CATALOG_ORG_ID } from "@repo/contracts/ai-catalog-admin";
import {
  listPlatformOrganizations,
  type OrganizationList,
} from "@/lib/live-platform-organizations";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CatalogOrganizationPicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = React.useState("");
  const [cursor, setCursor] = React.useState<string>();
  const [page, setPage] = React.useState<OrganizationList>();
  const [error, setError] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    setError(false);
    void listPlatformOrganizations(query, cursor).then(
      (result) => {
        if (active)
          setPage((previous) =>
            cursor && previous
              ? {
                  ...result,
                  organizations: [
                    ...previous.organizations,
                    ...result.organizations,
                  ],
                }
              : result,
          );
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [query, cursor, retry]);
  return (
    <fieldset className="basis-full space-y-2">
      <legend>
        {t("aiCatalog.selectedOrgs")} ({value.length})
      </legend>
      <Input
        aria-label={t("aiCatalog.organizationSearch")}
        placeholder={t("aiCatalog.organizationSearch")}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setCursor(undefined);
          setPage(undefined);
        }}
      />
      {page?.organizations
        .filter((org) => org.orgId !== PLATFORM_CATALOG_ORG_ID)
        .map((org) => (
          <label className="flex gap-2" key={org.orgId}>
            <input
              type="checkbox"
              value={org.orgId}
              checked={value.includes(org.orgId)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value, org.orgId]
                    : value.filter((id) => id !== org.orgId),
                )
              }
            />
            {org.name}
          </label>
        ))}
      {page?.nextCursor && (
        <Button
          variant="outline"
          onClick={() => setCursor(page.nextCursor ?? undefined)}
        >
          {t("aiCatalog.moreOrganizations")}
        </Button>
      )}
      {error && (
        <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
          {t("aiCatalog.failed")}
        </Button>
      )}
    </fieldset>
  );
}

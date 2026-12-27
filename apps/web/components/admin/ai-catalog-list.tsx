"use client";

import { Bot, Boxes } from "lucide-react";
import { PLATFORM_CATALOG_ORG_ID } from "@repo/contracts/ai-catalog-admin";
import { Avatar } from "@/components/ui/avatar";
import type { AiCatalogEntry, AiCatalogKind } from "@/lib/ai-catalog-admin";
import { useI18n } from "@/lib/i18n/provider";
import { isAvatarKey } from "@/lib/interview-expert-avatar";
import { skillCatalogDescription, skillCatalogTitle } from "@/lib/skill-catalog-copy";
import { availabilityLabels, EntityCatalog, type EntityCatalogProps } from "./entity-catalog";

type ListProps = Pick<EntityCatalogProps<AiCatalogEntry>,
  "prefix" | "tabs" | "listFooter" | "description" | "headerActions" | "notices" | "status" | "rows" |
  "hideAuthorFilter" | "keyOf" | "onRefresh" | "selectedKey" | "onSelect" | "renderDetail" | "statusOf"
> & {
  kind: AiCatalogKind;
  currentOrgId?: string | null;
  emptyLabel?: string;
};

function inactiveOffer(row: AiCatalogEntry) {
  return row.tenantDisabled ? "disabled" : "not-enabled";
}

export function publicOfferLabel(row: AiCatalogEntry) {
  if (row.enabled) return availabilityLabels.enabled;
  return row.tenantEnabled ? "aiCatalog.upgradeAvailable" : availabilityLabels[inactiveOffer(row)];
}

export function catalogAvailability(row: AiCatalogEntry) {
  if (row.organizationAvailable ?? (row.enabled && row.published)) return "enabled";
  // A platform original has its own lifecycle. Only a tenant's offer can await activation.
  if (row.offer || (row.scope === "public" && row.organizationAvailable !== undefined)) {
    if (row.tenantEnabled) return "unavailable";
    return inactiveOffer(row);
  }
  return row.enabled ? "unavailable" : "disabled";
}

/** Keep row, search and detail copy identical for authored and installable entries. */
export function AiCatalogList({
  kind, currentOrgId, emptyLabel, renderDetail, ...list
}: ListProps) {
  const { t, locale } = useI18n();
  const title = (row: AiCatalogEntry) => kind === "skill"
    ? skillCatalogTitle(row.name, row.workSkillId, locale)
    : row.name;
  const description = (row: AiCatalogEntry) => kind === "skill"
    ? skillCatalogDescription(row.workSkillId, row.description, locale)
    : row.description.trim().toLowerCase() === kind ? undefined : row.description.trim();
  function source(row: AiCatalogEntry) {
    if (!row.orgId || row.orgId === PLATFORM_CATALOG_ORG_ID) return t("aiCatalog.platform");
    return row.orgId === currentOrgId ? t("aiCatalog.currentOrg") : row.orgId;
  }

  return (
    <EntityCatalog
      {...list}
      rowList
      title={t(kind === "agent" ? "aiCatalog.agentTitle" : "aiCatalog.skillTitle")}
      sourceOf={source}
      authorOf={list.prefix.startsWith("public") ? undefined : row => t(row.authoredByMe ? "aiCatalog.mine" : "aiCatalog.others")}
      availabilityOf={list.prefix.startsWith("public") ? undefined : catalogAvailability}
      searchPlaceholder={t("aiCatalog.searchEntries")}
      searchTextOf={row => [row.id, row.versionId, row.name, row.workSkillId, title(row), description(row)].join(" ")}
      tagsOf={() => []}
      emptyState={<p>{emptyLabel ?? t("aiCatalog.empty")}</p>}
      renderCard={row => ({
        title: title(row),
        description: description(row),
        leading: (
          <span className={kind === "skill" ? "flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground" : "flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"}>
            {row.avatarUrl || isAvatarKey(row.avatarKey ?? null) ? (
              <Avatar initials={row.name.slice(0, 1)} src={row.avatarUrl} avatarKey={row.avatarKey} className="size-10" />
            ) : kind === "agent" ? <Bot aria-hidden /> : <Boxes aria-hidden />}
          </span>
        ),
      })}
      detailTitle={title}
      renderDetail={row => (
        <div className="space-y-4">
          {description(row) && <p className="whitespace-pre-wrap break-words text-13 leading-relaxed">{description(row)}</p>}
          {renderDetail(row)}
        </div>
      )}
    />
  );
}

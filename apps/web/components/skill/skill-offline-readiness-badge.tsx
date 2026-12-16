"use client";

import * as React from "react";
import { localAiRuntime } from "@repo/contracts";
import { useI18n } from "@/lib/i18n/provider";

export interface SkillOfflineReadinessBadgeProps {
  readonly requirements?: localAiRuntime.SkillRuntimeRequirementsValue;
  readonly deviceTier: localAiRuntime.HardwareTierValue;
  readonly availableCapabilities: readonly localAiRuntime.StandardCapabilityIdValue[];
  readonly locale?: "zh" | "zh-CN" | "en";
  readonly onInstallMissingModels?: (
    missingCapabilities: readonly localAiRuntime.StandardCapabilityIdValue[],
  ) => void;
}

export function SkillOfflineReadinessBadge(
  props: SkillOfflineReadinessBadgeProps,
): React.ReactElement {
  const { locale: contextLocale, t } = useI18n();
  const isEn = props.locale !== undefined ? props.locale === "en" : contextLocale === "en";
  const locale = isEn ? "en" : "zh";
  const readiness = React.useMemo(
    () =>
      localAiRuntime.evaluateSkillOfflineReadiness({
        requirements: props.requirements,
        deviceTier: props.deviceTier,
        availableCapabilities: props.availableCapabilities,
      }),
    [props.requirements, props.deviceTier, props.availableCapabilities],
  );

  if (readiness.status === "ready") {
    return (
      <span
        data-testid="skill-offline-readiness-badge"
        data-status="ready"
        className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
      >
        {locale === "zh" ? t("bilingualR13R14.skill.offline.ready") : "Offline Ready"}
      </span>
    );
  }

  if (readiness.status === "missing_capabilities") {
    const label =
      locale === "zh"
        ? t("bilingualR13R14.skill.offline.downloadModels", { count: readiness.missingCapabilities.length })
        : `Download Models (${readiness.missingCapabilities.length})`;
    if (props.onInstallMissingModels) {
      return (
        <button
          type="button"
          data-testid="skill-offline-readiness-badge"
          data-status="missing_capabilities"
          onClick={() => props.onInstallMissingModels?.(readiness.missingCapabilities)}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground transition-colors hover:bg-accent"
          title={readiness.missingCapabilities.join(", ")}
        >
          {label}
        </button>
      );
    }
    return (
      <span
        data-testid="skill-offline-readiness-badge"
        data-status="missing_capabilities"
        className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground"
        title={readiness.missingCapabilities.join(", ")}
      >
        {label}
      </span>
    );
  }

  if (readiness.status === "hardware_insufficient") {
    return (
      <span
        data-testid="skill-offline-readiness-badge"
        data-status="hardware_insufficient"
        className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
      >
        {locale === "zh"
          ? t("bilingualR13R14.skill.offline.requiresTier", { tier: readiness.requiredTier })
          : `Requires ${readiness.requiredTier}`}
      </span>
    );
  }

  return (
    <span
      data-testid="skill-offline-readiness-badge"
      data-status="online_only"
      className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground"
    >
      {locale === "zh" ? t("bilingualR13R14.skill.offline.onlineOnly") : "Online Only"}
    </span>
  );
}

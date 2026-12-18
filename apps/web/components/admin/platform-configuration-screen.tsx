"use client";

import { Activity } from "lucide-react";
import { PlatformLink } from "./platform-controls";
import { OperatorSessionBoundary } from "./operator-session-boundary";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { UiState } from "@/lib/ui-state";
import { Button } from "@/components/ui/button";
import { ConfigurationLayout, configurationGroupName, configurationGroups, type ConfigurationCategory, type ConfigurationSection } from "./configuration-layout";
import { AdminScreen } from "./admin-screen";
import { ProductCatalogSettings } from "./product-catalog-settings";
import { ConsumptionSettingsPanel } from "./consumption-settings-panel";
import { ConsolidationSettingPanel, ExtractionSloPanel } from "./memory-ops-panels";
import { TelemetryConsentPanel } from "./telemetry-settings-screen";
import { PlatformExtractionSettingPanel } from "./platform-extraction-setting-panel";

export function PlatformConfigurationScreen({ state }: { state: UiState }) {
  return <OperatorSessionBoundary><ConfigurationBody state={state} /></OperatorSessionBoundary>;
}

function ConfigurationBody({ state }: { state: UiState }) {
  const { t, locale } = useI18n();
  const [category, setCategory] = useState<ConfigurationCategory>("module");
  const [selected, setSelected] = useState<Record<ConfigurationCategory, ConfigurationSection>>({ module: "积分", system: configurationGroups.system[0] });
  const group = selected[category];
  function select(key: ConfigurationCategory, name = selected[key]) {
    setCategory(key);
    setSelected(previous => ({ ...previous, [key]: name }));
    // A telemetry deep link should not reopen its consent panel once another group is selected.
    const url = new URL(window.location.href);
    if (url.searchParams.get("section") === "telemetry" && name !== "数据治理") {
      url.searchParams.delete("section");
      window.history.replaceState(window.history.state, "", url);
    }
  }
  const [market, setMarket] = useState<"cn" | "us">("cn");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("section") === "telemetry") {
      setCategory("system");
      setSelected(previous => ({ ...previous, system: "数据治理" }));
    }
  }, []);
  const isChinese = locale === "zh-CN";
  const title = t("adminNavigation.item.configuration");

  return (
    <AdminScreen state={state} moduleLabel={title} title={title} hideOrgIdentity liveBacked
      titleAside={<PlatformLink href="/platform-admin/ops-status"><Activity aria-hidden className="h-4 w-4" />{t("platformOps.title")}</PlatformLink>}
      intro={isChinese ? "查看和编辑当前部署的配置。" : "View and edit settings for this deployment."}
      emptyHint={isChinese ? "暂无配置。" : "No settings available."}
      denialReason={t("platformOps.denial")} successMessage={t("platformOps.consumption.saved")}>
      <ConfigurationLayout category={category} group={group} chinese={isChinese}
        onCategory={select}
        onGroup={name => select(category, name)}>
      {group === "平台能力与治理" ? (
        <div className="space-y-4">
          <PlatformExtractionSettingPanel />
          <ConsolidationSettingPanel />
        </div>
      ) : group === "数据治理" ? (
        <div className="space-y-4">
          <PlatformLink href="/platform-admin/telemetry">{t("adminNavigation.item.telemetry")}</PlatformLink>
          <TelemetryConsentPanel />
        </div>
      ) : group === "知识图谱与检索" ? (
        <div className="space-y-4">
          <PlatformExtractionSettingPanel />
          <ConsolidationSettingPanel />
          <ExtractionSloPanel />
        </div>
      ) : group === "积分" || group === "订阅与套餐" ? (
        <section className="space-y-4" aria-labelledby="platform-configuration-credits">
          <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="platform-configuration-credits" className="text-18 font-semibold">{isChinese ? group : group === "积分" ? "Credits" : "Subscriptions"}</h2>
          <div role="group" aria-label={isChinese ? "计费市场" : "Billing market"} className="flex flex-wrap gap-2">
            {(["cn", "us"] as const).map((option) => (
              <Button key={option} type="button" variant={market === option ? "secondary" : "ghost"}
                aria-pressed={market === option} onClick={() => setMarket(option)}>
                {option === "cn" ? (isChinese ? "中国市场" : "China") : (isChinese ? "美国市场" : "United States")}
              </Button>
            ))}
          </div>
          </div>
          {group === "积分" && <ConsumptionSettingsPanel key={market} market={market} />}
          <ProductCatalogSettings key={market + group} market={market} kind={group === "积分" ? "credit_topup" : "subscription"} />
        </section>
      ) : (
        <section className="space-y-3 rounded-control border border-border bg-card p-4 text-13">
          <h2 className="text-16 font-semibold">{configurationGroupName(group, isChinese)}</h2>
          <p className="text-muted-foreground">{isChinese ? "此分组暂未接入可编辑配置。" : "Editable settings are not yet available for this group."}</p>
          <div className="flex flex-wrap gap-2">
            {group === "运行诊断" && <PlatformLink href="/platform-admin/ops-status">{t("platformOps.title")}</PlatformLink>}
            {group === "反馈" && <PlatformLink href="/platform-admin/inbox">{t("adminNavigation.item.inbox")}</PlatformLink>}
            {group === "AI 基础配置" && <PlatformLink href="/platform-admin/model">{t("adminNavigation.item.model")}</PlatformLink>}
            {group === "Agent 与 Skill" && <>
              <PlatformLink href="/platform-admin/agent">{t("adminNavigation.item.agent")}</PlatformLink>
              <PlatformLink href="/platform-admin/skill">{t("adminNavigation.item.skill")}</PlatformLink>
            </>}
          </div>
        </section>
      )}
      </ConfigurationLayout>
    </AdminScreen>
  );
}

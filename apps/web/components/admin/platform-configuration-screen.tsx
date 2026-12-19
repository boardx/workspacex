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

// Stable URLs must survive label translations and navigation reordering.
const sections = {
  "平台能力与治理": "governance", "AI 基础配置": "ai", "数据治理": "telemetry",
  "订阅与套餐": "subscriptions", "积分": "credits", "支付渠道": "payments", "聊天": "chat",
  "Agent 与 Skill": "capabilities", "研究": "research", "访谈": "interviews", "问卷": "surveys",
  "画布": "canvas", "项目": "projects", "知识图谱与检索": "knowledge", "录音与转录": "transcription",
  Workflow: "workflow", "反馈": "feedback", "运行诊断": "diagnostics", "组织首页": "home",
} satisfies Record<ConfigurationSection, string>;
type Market = "cn" | "us";

function ConfigurationBody({ state }: { state: UiState }) {
  const { t, locale } = useI18n();
  const [category, setCategory] = useState<ConfigurationCategory>("module");
  const [selected, setSelected] = useState<Record<ConfigurationCategory, ConfigurationSection>>({ module: "积分", system: configurationGroups.system[0] });
  const group = selected[category];
  const [market, setMarket] = useState<Market>("cn");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    function restore() {
      const params = new URLSearchParams(window.location.search);
      const section = params.get("section");
      const key = configurationGroups.system.some(name => sections[name] === section) ? "system" : "module";
      const target = configurationGroups[key].find(name => sections[name] === section) ?? "积分";
      setCategory(key);
      setSelected(previous => ({ ...previous, [key]: target }));
      setMarket(params.get("market") === "us" ? "us" : "cn");
      setReady(true);
    }
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  function select(key: ConfigurationCategory, name = selected[key], nextMarket = market) {
    if (key === category && name === group && nextMarket === market) return;
    setCategory(key);
    setSelected(previous => ({ ...previous, [key]: name }));
    setMarket(nextMarket);
    const url = new URL(window.location.href);
    url.searchParams.set("section", sections[name]);
    if (nextMarket === "us") url.searchParams.set("market", "us");
    else url.searchParams.delete("market");
    window.history.pushState(window.history.state, "", url);
  }

  // Never mount the default credit editor (or read its prices) before restoring the requested group.
  if (!ready) return <p role="status">{t("catalog.loading")}</p>;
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
                aria-pressed={market === option} onClick={() => select(category, group, option)}>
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

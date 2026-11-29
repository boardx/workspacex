"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { AdminNav } from "./admin-nav";
import { AgentScreen } from "./agent-screen";
import { CapabilityCatalogScreen } from "./capability-catalog-screen";
import { PublicAiCatalog } from "./public-ai-catalog";
import { AgentDirectoryWorkspace } from "@/components/agent/agent-directory-workspace";
import { SkillCatalogLive } from "@/components/skill/skill-catalog-live";
import { WorkSkillCatalog } from "@/components/skill/work-skill-catalog";
import { useSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import { agentChatHref } from "@/lib/agent-directory";
import type { AiCatalogKind } from "@/lib/ai-catalog-admin";
import { Button } from "@/components/ui/button";

type View = "organization" | "public" | "manage" | "catalog" | "work-catalog";
export function OrganizationAiCatalog({
  kind,
  initialScreen,
  standalone = false,
}: {
  kind: AiCatalogKind;
  initialScreen?: string;
  standalone?: boolean;
}) {
  const { session, identity } = useSession();
  const { t } = useI18n();
  const router = useRouter();
  const initial: View =
    initialScreen === "catalog"
      ? "catalog"
      : initialScreen === "work-catalog"
        ? "work-catalog"
        : initialScreen === "public"
          ? "public"
          : initialScreen === "manage" && kind === "agent" ? "manage" : "organization";
  const [view, setView] = React.useState<View>(initial);
  React.useEffect(()=>setView(initial),[initial]);
  const canManage = !standalone && identity?.orgRole === "admin";
  const active = view === "manage" && !canManage ? "organization" : view;
  const tabs: { id: View; label: string }[] = [
    { id: "organization", label: t("aiCatalog.organization") },
    { id: "public", label: t("aiCatalog.public") },
    ...(kind === "agent"
      ? canManage
        ? [{ id: "manage" as const, label: t("aiCatalog.manage") }]
        : []
      : [
          { id: "catalog" as const, label: t("aiCatalog.directory") },
          { id: "work-catalog" as const, label: t("aiCatalog.workSkills") },
        ]),
  ];
  return (
    <AppShell
      previewRole={null}
      left={standalone ? undefined : (
        <AdminNav
          active={kind === "agent" ? "org-agent" : "org-skill"}
          scope="org"
        />
      )}
    >
      <div
        className="mx-auto w-full max-w-screen-2xl space-y-5 p-4 md:p-6"
        key={`${session?.currentOrgId}:${session?.userId}:${kind}`}
      >
        <div
          className="flex flex-wrap gap-2"
          aria-label={t(
            kind === "agent" ? "aiCatalog.agentTitle" : "aiCatalog.skillTitle",
          )}
        >
          {kind === "agent" && standalone ? <Button variant="outline" data-testid="control-workpaper-entry" onClick={()=>router.push("/work-stack/control-workpaper")}>控制底稿合成试运行</Button> : null}
          {kind === "agent" && standalone ? <><Button variant="outline" data-testid="supply-entry" onClick={()=>router.push("/work-stack/supply")}>分期库存合成试运行（D035候选）</Button><Button variant="outline" data-testid="revenue-entry" onClick={()=>router.push("/work-stack/revenue")}>收入漏斗与预测合成试运行（D045候选）</Button><Button variant="outline" data-testid="learning-entry" onClick={()=>router.push("/work-stack/learning")}>学习目标与评估覆盖合成试运行（D047候选）</Button><Button variant="outline" data-testid="traceability-entry" onClick={()=>router.push("/work-stack/traceability")}>需求与验收追溯合成试运行（D049候选）</Button><Button variant="outline" data-testid="process-entry" onClick={()=>router.push("/work-stack/process")}>流程路径与等待合成试运行（D050候选）</Button><Button variant="outline" data-testid="credit-entry" onClick={()=>router.push("/work-stack/credit")}>偿债覆盖与契约余量合成试运行（D051候选）</Button><Button variant="outline" data-testid="valuation-entry" onClick={()=>router.push("/work-stack/valuation")}>贴现现金流与情景合成试运行（D052候选）</Button><Button variant="outline" data-testid="usability-entry" onClick={()=>router.push("/work-stack/usability")}>可用性观察与证据合成试运行（D043候选）</Button><Button variant="outline" data-testid="iam-entry" onClick={()=>router.push("/work-stack/iam")}>IAM声明路径合成试运行（D042候选）</Button><Button variant="outline" data-testid="emissions-entry" onClick={()=>router.push("/work-stack/emissions")}>声明排放因子账合成试运行（D060候选）</Button><Button variant="outline" data-testid="lean-entry" onClick={()=>router.push("/work-stack/lean")}>价值流与takt复核合成试运行（D012候选）</Button><Button variant="outline" data-testid="decision-entry" onClick={()=>router.push("/work-stack/decision")}>概率与后悔值复核合成试运行（D017候选）</Button><Button variant="outline" data-testid="logistics-entry" onClick={()=>router.push("/work-stack/logistics")}>路线窗口与载重复核合成试运行（D029候选）</Button><Button variant="outline" data-testid="growth-entry" onClick={()=>router.push("/work-stack/growth")}>渠道漏斗与获客成本合成试运行（D004候选）</Button><Button variant="outline" data-testid="redesign-entry" onClick={()=>router.push("/work-stack/redesign")}>流程改造差量与回本边界合成试运行（D014候选）</Button><Button variant="outline" data-testid="spc-entry" onClick={()=>router.push("/work-stack/spc")}>过程稳定性与能力边界合成试运行（D013候选）</Button><Button variant="outline" data-testid="adoption-entry" onClick={()=>router.push("/work-stack/adoption")}>变革采用度与阻碍分层合成试运行（D016候选）</Button><Button variant="outline" data-testid="flow-entry" onClick={()=>router.push("/work-stack/flow")}>流动周期与在制老化合成试运行（D015候选）</Button><Button variant="outline" data-testid="oee-entry" onClick={()=>router.push("/work-stack/oee")}>OEE分解与时间损失合成试运行（D019候选）</Button><Button variant="outline" data-testid="sourcing-entry" onClick={()=>router.push("/work-stack/sourcing")}>多源供应中断额度与缺口合成试运行（D020候选）</Button><Button variant="outline" data-testid="retail-entry" onClick={()=>router.push("/work-stack/retail")}>零售贡献与退货成本分解合成试运行（D021候选）</Button><Button variant="outline" data-testid="statements-entry" onClick={()=>router.push("/work-stack/statements")}>报表现金与权益勾稽合成试运行（D008候选）</Button><Button variant="outline" data-testid="repricing-entry" onClick={()=>router.push("/work-stack/repricing")}>银行声明重定价期限与敏感性合成试运行（D022候选）</Button><Button variant="outline" data-testid="compat-entry" onClick={()=>router.push("/work-stack/compat")}>声明API版本兼容方向合成试运行（D038候选）</Button><Button variant="outline" data-testid="availability-entry" onClick={()=>router.push("/work-stack/availability")}>架构依赖可用性与不可用预算合成试运行（D039候选）</Button><Button variant="outline" data-testid="allocation-entry" onClick={()=>router.push("/work-stack/allocation")}>人机复核工作量场景合成试运行（D018候选）</Button><Button variant="outline" data-testid="assessment-entry" onClick={()=>router.push("/work-stack/assessment")}>题目作答覆盖与题余相关合成试运行（D026候选）</Button><Button variant="outline" data-testid="load-entry" onClick={()=>router.push("/work-stack/load")}>负荷一步回测与配对误差合成试运行（D028候选）</Button><Button variant="outline" data-testid="rfi-entry" onClick={()=>router.push("/work-stack/rfi")}>施工RFI图版绑定与阻塞合成试运行（D027候选）</Button><Button variant="outline" data-testid="intake-entry" onClick={()=>router.push("/work-stack/intake")}>公共服务声明材料包检查合成试运行（D030候选）</Button><Button variant="outline" data-testid="talent-entry" onClick={()=>router.push("/work-stack/talent")}>岗位能力证据差距合成试运行（D010候选）</Button><Button variant="outline" data-testid="claims-entry" onClick={()=>router.push("/work-stack/claims")}>声明损失免赔与限额分层合成试运行（D023候选）</Button><Button variant="outline" data-testid="obligations-entry" onClick={()=>router.push("/work-stack/obligations")}>条款版本与义务依赖影响合成试运行（D009候选）</Button><Button variant="outline" data-testid="bedflow-entry" onClick={()=>router.push("/work-stack/bedflow")}>非临床床位占用与周转冲突合成试运行（D024候选）</Button><Button variant="outline" data-testid="safety-entry" onClick={()=>router.push("/work-stack/safety")}>合成安全报告修订去重合成试运行（D025候选）</Button><Button variant="outline" data-testid="endpoint-entry" onClick={()=>router.push("/work-stack/endpoint")}>端点分母与缺测边界合成试运行（D054候选）</Button><Button variant="outline" data-testid="dossier-entry" onClick={()=>router.push("/work-stack/dossier")}>申报材料跨文件一致性合成试运行（D055候选）</Button><Button variant="outline" data-testid="medinfo-entry" onClick={()=>router.push("/work-stack/medinfo")}>医学沟通引用数值保真合成试运行（D056候选）</Button><Button variant="outline" data-testid="editorial-entry" onClick={()=>router.push("/work-stack/editorial")}>内容覆盖与编辑容量合成试运行（D044候选）</Button><Button variant="outline" data-testid="lease-entry" onClick={()=>router.push("/work-stack/lease")}>租赁期间现金流合成试运行（D058候选）</Button><Button variant="outline" data-testid="energy-entry" onClick={()=>router.push("/work-stack/energy")}>负荷与电价成本合成试运行（D059候选）</Button><Button variant="outline" data-testid="riskquant-entry" onClick={()=>router.push("/work-stack/riskquant")}>损失情景与分位数合成试运行（D053候选）</Button><Button variant="outline" data-testid="construction-entry" onClick={()=>router.push("/work-stack/construction")}>挣值与成本偏差合成试运行（D057候选）</Button><Button variant="outline" data-testid="support-entry" onClick={()=>router.push("/work-stack/support")}>首次响应SLA合成试运行（D046候选）</Button><Button variant="outline" data-testid="pipeline-entry" onClick={()=>router.push("/work-stack/pipeline")}>管道契约与逐行质量合成试运行（D041候选）</Button><Button variant="outline" data-testid="analytics-entry" onClick={()=>router.push("/work-stack/analytics")}>指标分母与缺失分析合成试运行（D040候选）</Button><Button variant="outline" data-testid="quality-entry" onClick={()=>router.push("/work-stack/quality")}>FMEA评分复核合成试运行（D036候选）</Button><Button variant="outline" data-testid="manufacturing-entry" onClick={()=>router.push("/work-stack/manufacturing")}>工序产能冲突合成试运行（D037候选）</Button><Button variant="outline" data-testid="treasury-entry" onClick={()=>router.push("/work-stack/treasury")}>日期现金缺口合成试运行（D033候选）</Button><Button variant="outline" data-testid="finance-entry" onClick={()=>router.push("/work-stack/finance")}>利润差异桥合成试运行（D031候选）</Button><Button variant="outline" data-testid="procurement-entry" onClick={()=>router.push("/work-stack/procurement")}>采购比较合成试运行（D034候选）</Button><Button variant="outline" data-testid="compliance-entry" onClick={()=>router.push("/work-stack/compliance")}>监管控制缺口合成试运行（D048候选）</Button><Button variant="outline" data-testid="reconciliation-entry" onClick={()=>router.push("/work-stack/reconciliation")}>账簿对账合成试运行（D032候选）</Button><Button variant="outline" data-testid="grant-program-entry" onClick={()=>router.push("/work-stack/grant-program")}>资助资格合成试运行（D062候选）</Button><Button variant="outline" data-testid="risk-register-entry" onClick={()=>router.push("/work-stack/candidates/D064")}>风险登记合成试运行</Button><Button variant="outline" data-testid="policy-options-entry" onClick={()=>router.push("/work-stack/candidates/D061")}>政策比较合成试运行</Button></> : null}
          {tabs.map((tab) => (
            <Button
              key={tab.id}
              variant={active === tab.id ? "primary" : "outline"}
              onClick={()=>{setView(tab.id);const query=new URLSearchParams(window.location.search);query.set("screen",tab.id === "organization" ? "library" : tab.id);router.replace(`${standalone ? "" : "/org-admin"}/${kind}?${query}`,{scroll:false});}}
              aria-pressed={active === tab.id}
            >
              {tab.label}
            </Button>
          ))}
        </div>
        {active === "public" ? (
          <PublicAiCatalog kind={kind} />
        ) : kind === "agent" ? (
          active === "manage" ? (
            <AgentScreen state="default" />
          ) : (
            <AgentDirectoryWorkspace
              onStartChat={(id, prefill) =>
                router.push(agentChatHref(id, prefill))
              }
            />
          )
        ) : active === "catalog" ? (
          <CapabilityCatalogScreen kind="skill" />
        ) : active === "work-catalog" ? (
          <WorkSkillCatalog />
        ) : (
          <SkillCatalogLive />
        )}
      </div>
    </AppShell>
  );
}

"use client";
import * as React from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { projectResultsBackflowEn } from "@/lib/i18n/namespaces/project-results";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SectionTitle, StatChip } from "./parts";
import { ROLE_CAN_WRITE, ROLE_STAGE_CONTROL, type ProjectRole } from "@/lib/project-workbench";
import { BACKFLOW_BADGE_LABEL, type ProjectOverview } from "@/lib/live-projects";
import type { QueryProvenanceOut, ProvenanceEventType } from "@/lib/live-provenance";

/**
 * 成果沉淀（原型 isWsAfter，F964 接真）—— 项目结论 / 假设状态 / 成果去向 /
 * 发布结论 / 候选决策 / 审计与反馈。
 *
 * ⚠ **这次的接线不是「全部接真」，是按（现已删除的）`lib/mock/project.ts` 头注（第 22-26 行）
 *   逐条核实契约有没有出处，分两类处理**——同 F172（`tab-overview.tsx`）与 F963
 *   （`tab-live.tsx`）建立的纪律：把有出处的接真，把没出处的编造数据整块降级为
 *   如实空态，不让两者同屏并列、用户分不清真假。
 *
 * 接真的两块（`coverage.md` 逐字点名的前端消费点）：
 *   · **成果去向** —— uc-00-2 V1/V8/V9：接 `getProjectOverview` 返回的白名单字段
 *     `backflow`（`listBackflow` 的项目侧投影，phase-00 已签核已实现，`tab-overview.tsx`
 *     F362 已经用过同一份数据，本次是第二个消费点，不重新声明第二次拉取）。
 *   · **审计与反馈** —— uc-00-1 V10 / uc-00-3 V11：接 `queryProvenance`（phase-00 唯一
 *     的审计检索面，`live-provenance.ts` 头注「不许另造」），按 `targetKind:"project"`
 *     + `targetId` 收窄到本项目。
 *
 * 降级为如实空态的四块（原 `lib/mock/project.ts` 第 22-26 行逐条标注「契约未建模」）：
 *   · **项目结论**（结论文本 + 签字人）—— 全仓没有「项目结论」这个实体，`provenance`
 *     只记事件不记结论文本，`getProjectOverview` 白名单四件里没有它。
 *   · **假设状态**（已验证/待验证/已推翻计数）—— 全仓 grep `hypothesis`/「假设状态」
 *     零命中，没有假设实体，遑论其状态机。
 *   · **发布结论**（危险动作：绑定确定版本 + 二次确认）—— 没有「发布」这个领域动作，
 *     点「发布」除了在本地 `setState` 弹一个对话框、不产生任何真实副作用，这正是
 *     AGENTS.md 点名的「假功能缺陷」，不能留（不同于「数据展示缺口」，这是危险动作
 *     没有真实后果却看起来像有）。
 *   · **候选决策**（来自转写待签署）—— 没有「候选决策」实体，`签署` 按钮同上没有
 *     真实副作用，同一理由降级。
 *   这四块契约层面缺什么、需要补哪些领域模型，登记在 `coverage.md`
 *   uc-00-2/uc-00-3 对应行与本 feature 的 `design-signoff.md` 追加说明里，
 *   不在这里发明。
 */
export function TabResults({
  view, readOnly = false, deliveryHref,
  liveOverview = null, liveOverviewLoading = false, liveOverviewError = null,
  liveAudit = null, liveAuditLoading = false, liveAuditError = null,
}: {
  view: ProjectRole;
  readOnly?: boolean;
  deliveryHref?: string;
  /** F964：白名单四件里的 `backflow`；`null` = 未登录 / 没有 `?org=` / 还没查到 */
  liveOverview?: ProjectOverview | null;
  liveOverviewLoading?: boolean;
  liveOverviewError?: string | null;
  /** F964：按本项目收窄的真实审计事件；`null` = 未登录 / 没有 `?org=` / 还没查到 */
  liveAudit?: QueryProvenanceOut | null;
  liveAuditLoading?: boolean;
  liveAuditError?: string | null;
}) {
  const { t } = useI18n();
  const canWrite = ROLE_CAN_WRITE[view] && !readOnly;
  const canPublish = ROLE_STAGE_CONTROL[view] && !readOnly;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6" data-testid="project-results">
      {deliveryHref && <Button asChild className="self-start" variant="outline"><Link href={deliveryHref}>{t("projectResults.deliveryReview")}</Link></Button>}
      {/* 成果去向 —— 接真：getProjectOverview.backflow（uc-00-2 V1/V8/V9）。真实内容排最前。 */}
      <section>
        <SectionTitle meta={t("projectResults.backflowMeta")}>{t("projectResults.destinations")}</SectionTitle>
        <Card>
          <BackflowPanel overview={liveOverview} loading={liveOverviewLoading} error={liveOverviewError} />
        </Card>
      </section>

      {/* 审计与反馈 —— 接真：queryProvenance（uc-00-1 V10 / uc-00-3 V11） */}
      <section>
        <SectionTitle meta={t("projectResults.auditMeta")}>{t("projectResults.audit")}</SectionTitle>
        <Card data-testid="project-results-audit">
          <AuditPanel audit={liveAudit} loading={liveAuditLoading} error={liveAuditError} />
        </Card>
      </section>
      {/* 契约未建模的四项（项目结论 / 假设状态 / 发布结论 / 候选决策）收进一张「即将开放」卡，
          不再各占一个整宽空框；不发明数据，也不放会产生假副作用的按钮（发布 / 签署）。 */}
      <section>
        <SectionTitle meta={t("projectResults.soonMeta")}>{t("projectResults.soon")}</SectionTitle>
        <Card>
          <ul className="divide-y divide-border">
            <li className="flex flex-col gap-0.5 px-4 py-3">
              <span className="text-13 font-medium">{t("projectResults.conclusion")}</span>
              <p className="text-12 leading-relaxed text-muted-foreground" data-testid="project-results-conclusion-unavailable">{t("projectResults.conclusionHelp")}</p>
            </li>
            <li className="flex flex-col gap-0.5 px-4 py-3">
              <span className="text-13 font-medium">{t("projectResults.hypotheses")}</span>
              <p className="text-12 leading-relaxed text-muted-foreground" data-testid="project-results-hypothesis-unavailable">{t("projectResults.hypothesesHelp")}</p>
            </li>
            {canPublish && (
              <li className="flex flex-col gap-0.5 px-4 py-3">
                <span className="text-13 font-medium">{t("projectResults.publish")}</span>
                <p className="text-12 leading-relaxed text-muted-foreground" data-testid="project-results-publish-unavailable">{t("projectResults.publishHelp")}</p>
              </li>
            )}
            {canWrite && (
              <li className="flex flex-col gap-0.5 px-4 py-3">
                <span className="text-13 font-medium">{t("projectResults.decisions")}</span>
                <p className="text-12 leading-relaxed text-muted-foreground" data-testid="project-results-candidates-unavailable">{t("projectResults.decisionsHelp")}</p>
              </li>
            )}
          </ul>
        </Card>
      </section>
    </div>
  );
}

function BackflowPanel({
  overview, loading, error,
}: { overview: ProjectOverview | null; loading: boolean; error: string | null }) {
  const { locale, t } = useI18n();
  if (loading) {
    return <div className="p-4 text-12 text-muted-foreground" data-testid="project-results-destinations-loading">{t("projectResults.destinationsLoading")}</div>;
  }
  if (error) {
    return (
      <div className="p-4 text-12 text-destructive" data-testid="project-results-destinations-error">
        {t("projectResults.destinationsError")}{error}
      </div>
    );
  }
  if (overview === null) {
    return (
      <div className="p-4 text-12 text-muted-foreground" data-testid="project-results-destinations-signed-out">
        {t("projectResults.signIn")}
      </div>
    );
  }
  if (overview.backflow.length === 0) {
    return <div className="p-4 text-12 text-muted-foreground" data-testid="project-results-destinations-empty">{t("projectResults.destinationsEmpty")}</div>;
  }
  return (
    <ul className="divide-y divide-border" data-testid="project-results-destinations-list">
      {overview.backflow.map((b) => (
        <li key={b.bindingId} className="flex items-center gap-2.5 px-3.5 py-2.5 text-12">
          <StatChip tone={b.badge === "pinned" ? "success" : b.badge === "live" ? "ai" : "neutral"}>
            {locale === "zh-CN" ? BACKFLOW_BADGE_LABEL[b.badge] : projectResultsBackflowEn[b.badge]}
          </StatChip>
          <span className="min-w-0 flex-1 truncate">{b.title} · {t("projectResults.version", { version: b.version })}</span>
          <span className="shrink-0 text-11 text-muted-foreground">{b.pinnedBy} · {b.pinnedAt}</span>
        </li>
      ))}
    </ul>
  );
}

const AUDIT_TYPE_LABEL: Partial<Record<ProvenanceEventType, MessageKey>> = {
  "unauthorized-attempt": "projectResults.unauthorized",
};

function AuditPanel({
  audit, loading, error,
}: { audit: QueryProvenanceOut | null; loading: boolean; error: string | null }) {
  const { locale, t } = useI18n();
  if (loading) {
    return <div className="p-3.5 text-12 text-muted-foreground" data-testid="project-results-audit-loading">{t("projectResults.auditLoading")}</div>;
  }
  if (error) {
    return (
      <div className="p-3.5 text-12 text-destructive" data-testid="project-results-audit-error">
        {t("projectResults.auditError")}{error}
      </div>
    );
  }
  if (audit === null) {
    return (
      <div className="p-3.5 text-12 text-muted-foreground" data-testid="project-results-audit-signed-out">
        {t("projectResults.signIn")}
      </div>
    );
  }
  if (audit.events.length === 0) {
    return <div className="p-3.5 text-12 text-muted-foreground" data-testid="project-results-audit-empty">{t("projectResults.auditEmpty")}</div>;
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <StatChip testId="project-results-audit-total">{t("projectResults.auditTotal", { count: audit.events.length })}{audit.nextCursor ? "+" : ""}</StatChip>
      </div>
      <ul className="divide-y divide-border" data-testid="project-results-audit-list">
        {audit.events.map((e) => (
          <li key={e.id} className="flex items-start gap-3 px-3.5 py-2.5">
            <span className="shrink-0 font-mono text-11 text-muted-foreground">{new Date(e.at).toLocaleString(locale)}</span>
            <StatChip>{AUDIT_TYPE_LABEL[e.type] ? t(AUDIT_TYPE_LABEL[e.type]!) : e.type}</StatChip>
            <div className="min-w-0 flex-1">
              <div className="text-12">{t("projectResults.actor")} {e.actorId} → {e.target.kind}:{e.target.id}</div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

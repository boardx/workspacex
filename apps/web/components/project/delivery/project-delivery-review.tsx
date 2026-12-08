"use client";

import { CHENGHAI_CONSULTING_PROJECT, chenghaiCaseEvidencePending } from "../growth/chenghai-consulting-case";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReleaseOverview } from "@repo/contracts/consulting-release";
import type { PilotAssessment, PilotLedger } from "@repo/contracts/consulting-pilot";
import { useCallback, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, ClipboardList } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n/provider";
import type { ProjectOverview } from "@/lib/live-projects";
import { consultingDeliveryStages } from "@repo/contracts/consulting-delivery-catalog";
import ConsultingPilotAssessmentPanel, { pilotDecisionText } from "./consulting-pilot-assessment";
import ConsultingFollowthroughPanel, { followthroughLabel, followthroughStages, isFollowthroughStage } from "./consulting-followthrough-panel";
import ConsultingReleasePanel, { releaseStateLabel } from "./consulting-release-panel";
import ConsultingPilotLedger from "./consulting-pilot-ledger";
import DeliveryClientReview from "./delivery-client-review";
import ImportDeliverySources from "./import-delivery-sources";
import PinnedDeliverySource from "./pinned-delivery-source";
import PinDeliverySource from "./pin-delivery-source";
import { pinnedWorkshopNotes } from "./pinned-workshop-notes";

const deliveryItems = consultingDeliveryStages.flatMap(stage => [...stage.items]);

const DeliveryCanvas = dynamic(() => import("./delivery-canvas"), { ssr: false });

type BackflowEntry = ProjectOverview["backflow"][number];
type TabHref = (tab: string, sub?: string) => string;

const text = {
  zh: {
    projects: "成果列表",
    files: "项目资料",
    workbench: "增长工作台",
    workflow: "运行与审批",
    intro: "按咨询阶段查看应交成果和当前项目的固定版。产物编号用于把项目成果放回相应的交付项。",
    index: "七阶段交付清单",
    backToStage: "返回阶段",
    sections: ["交付概览", "数据与证据", "发现与选择", "风险与待核验", "负责人", "下一步"],
    all: "全部阶段",
    search: "搜索阶段成果",
    stickyGuide: "一张便利贴只写一个问题或点子。整理固定版时，每行列一条。",
    noResults: "没有匹配的成果",
    pending: "待附固定版",
    blocked: "多个固定版待核对",
    pinned: "已固定",
    loading: "正在读取项目成果",
    unavailable: "暂时无法读取项目成果",
    count: (number: number) => `${number} 项`,
    version: (version: number) => `版本 ${version}`,
    formats: { card: "A3 卡片", proposal: "提案", document: "文档", canvas: "A3 共创画布", report: "报告", prototype: "交互原型" },
  },
  en: {
    projects: "Project outputs",
    files: "Project materials",
    workbench: "Growth workbench",
    workflow: "Runs and approvals",
    intro: "See the deliverables expected at each stage and the project's pinned versions. Use the deliverable code to associate an output with its stage.",
    index: "Seven delivery stages",
    backToStage: "Back to stage",
    sections: ["Deliverable", "Data and evidence", "Findings and options", "Risks and open questions", "Owner", "Next steps"],
    all: "All stages",
    search: "Find a deliverable",
    stickyGuide: "Use one sticky note for each question or idea. Put each item on its own line in the pinned source.",
    noResults: "No matching deliverables",
    pending: "Pinned version needed",
    blocked: "Multiple pinned versions to review",
    pinned: "Pinned",
    loading: "Loading project outputs",
    unavailable: "Unable to load project outputs",
    count: (number: number) => `${number} deliverables`,
    version: (version: number) => `Version ${version}`,
    formats: { card: "A3 card", proposal: "Proposal", document: "Document", canvas: "A3 workshop canvas", report: "Report", prototype: "Interactive prototype" },
  },
};

export const deliveryOverviewSub = "delivery";

export function isDeliveryReviewSub(sub: string | null) {
  return sub === deliveryOverviewSub || /^delivery-(?:[1-7]|A\d{2}-[TDSP]\d{2})$/.test(sub ?? "");
}

function pinnedByCode(entries: readonly BackflowEntry[]) {
  const grouped = new Map<string, BackflowEntry[]>();
  for (const entry of entries) {
    if (entry.mode !== "pinned" || entry.badge !== "pinned") continue;
    const code = entry.deliveryCode ?? /^((?:A\d{2})-[TDSP]\d{2})(?=$|[\s:：·|])/i.exec(entry.title.trim())?.[1]?.toUpperCase();
    if (!code) continue;
    const versions = grouped.get(code);
    if (versions) {
      if (!versions.some(row => row.artifactId === entry.artifactId && row.version === entry.version)) versions.push(entry);
    } else {
      grouped.set(code, [entry]);
    }
  }
  return grouped;
}

export function ProjectDeliveryReview({
  sub,
  tabHref,
  overview,
  loading,
  unavailable,
  readOnly,
  refreshOverview,
}: {
  sub: string;
  tabHref: TabHref;
  overview: ProjectOverview | null;
  loading: boolean;
  unavailable: boolean;
  readOnly: boolean;
  refreshOverview: () => void;
}) {
  const { locale, t } = useI18n();
  const pilotBatchId = useSearchParams()?.get("pilotBatch") ?? undefined;
  const pilotKey = overview ? JSON.stringify([overview.projectId, pilotBatchId]) : null;
  const [pilotSnapshot, setPilotSnapshot] = useState<{ key: string; ledger: PilotLedger } | null>(null);
  const setPilotLedger = useCallback((ledger: PilotLedger | null) => {
    setPilotSnapshot(ledger && pilotKey ? { key: pilotKey, ledger } : null);
  }, [pilotKey]);
  const pilotLedger = pilotSnapshot && pilotSnapshot.key === pilotKey ? pilotSnapshot.ledger : null;
  const [assessmentSnapshot, setAssessmentSnapshot] = useState<{ key: string; data: PilotAssessment } | null>(null);
  const setPilotAssessment = useCallback((data: PilotAssessment | null) => {
    setAssessmentSnapshot(data && pilotKey ? { key: pilotKey, data } : null);
  }, [pilotKey]);
  const pilotAssessment = assessmentSnapshot && assessmentSnapshot.key === pilotKey ? assessmentSnapshot.data : null;
  const [releaseSnapshot, setReleaseSnapshot] = useState<{ key: string; data: ReleaseOverview } | null>(null);
  const updateReleaseOverview = useCallback((data: ReleaseOverview) => {
    if (pilotKey) setReleaseSnapshot({ key: pilotKey, data });
  }, [pilotKey]);
  const releaseOverview = releaseSnapshot && releaseSnapshot.key === pilotKey ? releaseSnapshot.data : null;
  const [search, setSearch] = useState("");
  const [workshopSource, setWorkshopSource] = useState<{ key: string; text: string } | null>(null);
  const language = locale === "zh-CN" ? "zh" : "en";
  const copy = text[language];
  const activeStage = consultingDeliveryStages.find(stage =>
    sub === `delivery-${stage.id}` || stage.items.some(item => sub === `delivery-${item.code}`),
  );
  const activeItem = activeStage?.items.find(item => sub === `delivery-${item.code}`);
  const isChenghai = overview?.projectId === CHENGHAI_CONSULTING_PROJECT;
  const itemPosition = activeItem ? deliveryItems.findIndex(item => item.code === activeItem.code) : -1;
  const previousItem = itemPosition > 0 ? deliveryItems[itemPosition - 1] : undefined;
  const nextItem = itemPosition >= 0 ? deliveryItems[itemPosition + 1] : undefined;
  const assessmentMode = activeItem?.code === "A18-T18" ? "report" : activeItem?.code === "A18-D02" ? "decision" : null;
  const followthroughCode = activeItem && isFollowthroughStage(activeItem.code) ? activeItem.code : null;
  const releaseMode = activeItem?.code === "A19-T19" ? "checklist" : activeItem?.code === "A19-D02" ? "decision" : null;
  const persisted = useMemo(() => pinnedByCode(overview?.backflow ?? []), [overview?.backflow]);
  const activeVersions = activeItem ? persisted.get(activeItem.code) ?? [] : [];
  const pinned = activeVersions.length === 1 ? activeVersions[0] : undefined;
  const sourceKey = overview && pinned ? JSON.stringify([overview.projectId, activeItem?.code, pinned.bindingId, pinned.version]) : null;
  const updateWorkshopSource = useCallback((value: string | null) => {
    setWorkshopSource(value === null || sourceKey === null ? null : { key: sourceKey, text: value });
  }, [sourceKey]);
  const sourceText = sourceKey && workshopSource?.key === sourceKey ? workshopSource.text : null;
  const showDeliveryCode = (activeItem?.code === "A17-T17" && pilotLedger?.batch) || (assessmentMode && pilotAssessment?.batch) || (releaseMode && releaseOverview?.batch);
  const canvasTitle = activeItem
    ? `${showDeliveryCode ? `${activeItem.code} · ` : ""}${activeItem.title[language]}${pinned ? ` · ${copy.version(pinned.version)}` : ""}`
    : "";
  const notes = useMemo(() => {
    if (!activeItem) return [];
    const template = activeItem.code === "A11-T11"
      ? ["意图 Intent", "用户 User", "人与 Agent 分工", "工作流 Workflow", "上下文 Context", "闭环验证 Validation"]
      : copy.sections;
    const authored = sourceText ? pinnedWorkshopNotes(sourceText, template) : null;
    const reference = pinned ? [`${pinned.title} · ${copy.version(pinned.version)}`] : [];
    const liveNotes = activeItem.code === "A17-T17" && !pinned && pilotLedger?.batch
      ? pilotLedgerNotes(pilotLedger, language === "zh")
      : assessmentMode && pilotAssessment?.batch ? pilotAssessmentNotes(pilotAssessment, assessmentMode, language === "zh")
        : releaseMode && releaseOverview?.batch ? releaseNotes(releaseOverview, language === "zh")
          : followthroughCode && releaseOverview?.batch ? handoffNotes(releaseOverview, followthroughCode, language === "zh") : null;
    return template.map((title, index) => ({
      title, items: authored ? authored.get(title) ?? [] : liveNotes?.[index] ?? (index === 0 ? reference : []),
    }));
  }, [activeItem, assessmentMode, copy, followthroughCode, pinned, sourceText, pilotLedger, pilotAssessment, releaseMode, releaseOverview, language]);
  const missingData = loading || unavailable || overview === null;
  const query = search.trim().toLocaleLowerCase(locale);
  const matches = query ? consultingDeliveryStages.flatMap(stage =>
    stage.items.filter(item => `${item.code} ${item.title[language]}`.toLocaleLowerCase(locale).includes(query))
      .map(item => ({ stage, item })),
  ) : [];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 sm:p-6" data-testid="project-delivery-review">
      <div className="flex flex-wrap justify-between gap-2">
        <Button asChild size="sm" variant="ghost">
          <Link href={tabHref("results")}><ArrowLeft className="size-3.5" aria-hidden="true" />{copy.projects}</Link>
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline"><Link href={tabHref("content")}>{copy.files}</Link></Button>
          <Button asChild size="sm" variant="outline">
            <Link href={tabHref("growth", isChenghai && activeItem ? `consulting-${activeItem.code.split("-")[0]}` : undefined)}>
              {isChenghai ? (language === "zh" ? "返回咨询项目室" : "Back to consulting room") : copy.workbench}
            </Link>
          </Button>
          {overview && <Button asChild size="sm" variant="outline">
            <Link href={`/workflows/board?projectId=${encodeURIComponent(overview.projectId)}`}>{copy.workflow}</Link>
          </Button>}
        </div>
      </div>
      <header className="space-y-2 border-b border-border pb-4">
        <h1 className="text-24 font-semibold">{t("projectResults.deliveryReview")}</h1>
        <p className="max-w-prose text-14 text-muted-foreground">{copy.intro}</p>
        {missingData && <p role="status" className="text-13 text-muted-foreground">{loading ? copy.loading : copy.unavailable}</p>}
      </header>
      {activeItem && activeStage ? (
        <section className="space-y-3">
          <Button asChild size="sm" variant="ghost"><Link href={tabHref("results", `delivery-${activeStage.id}`)}>
            <ArrowLeft className="size-3.5" aria-hidden="true" />{copy.backToStage}
          </Link></Button>
          <nav className="flex flex-wrap gap-2" aria-label={language === "zh" ? "连续查看成果" : "Browse deliverables"}>
            {previousItem && <Button asChild size="sm" variant="outline">
              <Link href={tabHref("results", `delivery-${previousItem.code}`)}>{language === "zh" ? "上一项" : "Previous"} · {previousItem.code}</Link>
            </Button>}
            {nextItem && <Button asChild size="sm" variant="outline">
              <Link href={tabHref("results", `delivery-${nextItem.code}`)}>{language === "zh" ? "下一项" : "Next"} · {nextItem.code}</Link>
            </Button>}
          </nav>
          <h2 className="text-20 font-semibold">{activeItem.title[language]}</h2>
          {!missingData && <Badge tone={activeVersions.length === 1 ? "success" : activeVersions.length > 1 ? "attention" : "neutral"}>
            {activeVersions.length === 1 ? copy.pinned : activeVersions.length > 1 ? copy.blocked : copy.pending}
          </Badge>}
          {!missingData && !readOnly && overview && activeVersions.length <= 1 && <PinDeliverySource
            key={`${overview.projectId}:${activeItem.code}:${pinned?.bindingId ?? ""}`}
            projectId={overview.projectId}
            code={activeItem.code}
            bindingId={pinned?.bindingId ?? null}
            zh={language === "zh"}
            onPinned={refreshOverview}
          />}
          {!missingData && overview && pinned && sourceKey && <PinnedDeliverySource
            key={`source:${sourceKey}`}
            projectId={overview.projectId}
            bindingId={pinned.bindingId}
            version={pinned.version}
            zh={language === "zh"}
            onSource={updateWorkshopSource}
          />}
          {!missingData && overview && pinned?.deliveryCode === activeItem.code && sourceKey && <DeliveryClientReview
            key={`review:${sourceKey}`}
            projectId={overview.projectId}
            deliveryCode={activeItem.code}
            bindingId={pinned.bindingId}
            zh={language === "zh"}
            readOnly={readOnly}
          />}
          {!missingData && overview && activeItem.code === "A17-T17" && <ConsultingPilotLedger
            key={pilotKey} projectId={overview.projectId} batchId={pilotBatchId} zh={language === "zh"} readOnly={readOnly}
            authorizationHref={tabHref("results", "delivery-A16-T16")} assessmentHref={tabHref("results", "delivery-A18-T18")}
            onLedger={setPilotLedger} />}
          {!missingData && overview && assessmentMode && <ConsultingPilotAssessmentPanel
            key={`${pilotKey}:${assessmentMode}`} projectId={overview.projectId} batchId={pilotBatchId}
            zh={language === "zh"} readOnly={readOnly} mode={assessmentMode}
            ledgerHref={tabHref("results", "delivery-A17-T17")} reportHref={tabHref("results", "delivery-A18-T18")}
            decisionHref={tabHref("results", "delivery-A18-D02")} releaseHref={tabHref("results", "delivery-A19-T19")}
            onAssessment={setPilotAssessment} />}
          {!missingData && overview && releaseMode && <ConsultingReleasePanel
            key={`${pilotKey}:${releaseMode}`} projectId={overview.projectId} batchId={pilotBatchId} mode={releaseMode}
            zh={language === "zh"} readOnly={readOnly} pilotHref={tabHref("results", "delivery-A18-D02")}
            checklistHref={tabHref("results", "delivery-A19-T19")} decisionHref={tabHref("results", "delivery-A19-D02")}
            rolloutHref={tabHref("results", "delivery-A20-T20")} onOverview={updateReleaseOverview} />}
          {!missingData && overview && followthroughCode && <ConsultingFollowthroughPanel
            key={`${pilotKey}:${followthroughCode}`} projectId={overview.projectId} batchId={pilotBatchId} code={followthroughCode}
            zh={language === "zh"} readOnly={readOnly} href={code => tabHref("results", `delivery-${code}`)} onView={updateReleaseOverview} />}
          {isChenghai && chenghaiCaseEvidencePending(activeItem.code) && (
            <p className="rounded-control border border-border bg-muted/30 p-3 text-13">
              {language === "zh" ? "案例待补证 · 签认与回执请查看本页固定版评审和运行记录。" : "Case evidence pending. See the fixed-version review and run records for sign-offs and receipts."}
            </p>
          )}
          <p className="text-13 text-muted-foreground">{copy.stickyGuide}</p>
          <DeliveryCanvas key={activeItem.code} title={canvasTitle} code={activeItem.code} notes={notes} zh={language === "zh"} />
        </section>
      ) : <>
      {!activeStage && !unavailable && !readOnly && overview && <ImportDeliverySources
        key={overview.projectId} projectId={overview.projectId} zh={language === "zh"} refreshing={loading} onImported={refreshOverview} />}
      {!activeStage && <input
        className="h-10 rounded-control border border-border bg-background px-3 text-14 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        type="search"
        aria-label={copy.search}
        placeholder={copy.search}
        value={search}
        onChange={event => setSearch(event.currentTarget.value)}
      />}
      {activeStage ? (
        <section className="space-y-3">
          <Button asChild size="sm" variant="ghost">
            <Link href={tabHref("results", deliveryOverviewSub)} onClick={() => setSearch("")}><ArrowLeft className="size-3.5" aria-hidden="true" />{copy.all}</Link>
          </Button>
          <h2 className="text-20 font-semibold">{activeStage.title[language]}</h2>
          <Card>
            <ul className="divide-y divide-border">
              {activeStage.items.map(item => {
                const matches = persisted.get(item.code) ?? [];
                const pinned = matches.length === 1 ? matches[0] : undefined;
                return (
                  <li key={item.code} id={`delivery-${item.code}`} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:justify-between" data-testid={`project-delivery-${item.code}`}>
                    <div className="min-w-0 space-y-1">
                      <p className="text-12 text-muted-foreground">{item.code} · {copy.formats[item.format]}</p>
                      <h3 className="text-14 font-semibold"><Link className="underline" href={tabHref("results", `delivery-${item.code}`)}>{item.title[language]}</Link></h3>
                      {pinned && <p className="break-words text-13 text-muted-foreground">{pinned.title} · {copy.version(pinned.version)}</p>}
                    </div>
                    {!missingData && (
                      <Badge className="self-start" tone={pinned ? "success" : matches.length > 1 ? "attention" : "neutral"}>
                        {pinned ? copy.pinned : matches.length > 1 ? copy.blocked : copy.pending}
                      </Badge>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        </section>
      ) : query ? (
        <Card>
          {matches.length ? (
            <ul className="divide-y divide-border">
              {matches.map(({ item }) => (
                <li key={item.code}>
                  <Link href={tabHref("results", `delivery-${item.code}`)}
                    className="block rounded-control px-4 py-3 text-14 transition-colors duration-base motion-reduce:transition-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    {item.code} · {item.title[language]}
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="px-4 py-3 text-14 text-muted-foreground">{copy.noResults}</p>}
        </Card>
      ) : (
        <section className="space-y-3" aria-label={copy.index}>
          <h2 className="text-20 font-semibold">{copy.index}</h2>
          <Card>
            <ol className="divide-y divide-border">
              {consultingDeliveryStages.map(stage => (
                <li key={stage.id}>
                  <Link href={tabHref("results", `delivery-${stage.id}`)} className="flex items-center gap-3 rounded-control px-4 py-3 transition-colors duration-base motion-reduce:transition-none hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <ClipboardList className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-14 font-semibold">{stage.title[language]}</span>
                      <span className="block text-12 text-muted-foreground">{stage.start}–{stage.end} · {copy.count(stage.items.length)}</span>
                    </span>
                    <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ol>
          </Card>
        </section>
      )}
      </>}
    </div>
  );
}

function pilotLedgerNotes(ledger: PilotLedger, zh: boolean): string[][] {
  if (!ledger.batch) return [];
  const registered = ledger.events.filter(event => event.kind === "awaiting_review" || event.kind === "manual_required").length;
  const confirmed = ledger.events.filter(event => event.kind === "draft_confirmed").length;
  const manual = ledger.events.filter(event => event.kind === "manual_required").length;
  const closed = ledger.events.filter(event => event.kind === "manual_closed").length;
  return [
    [zh ? `隔离队列 ${ledger.batch.queue}` : `Isolated queue ${ledger.batch.queue}`],
    [zh ? `已登记 ${registered} 条样本` : `${registered} samples registered`],
    [zh ? `已确认 ${confirmed} 个草稿` : `${confirmed} drafts confirmed`],
    [zh ? `已转人工 ${manual} 条` : `${manual} routed manually`, zh ? `人工处置 ${closed} 条` : `${closed} resolved manually`],
    [zh ? "处置负责人为 A16 指定评审人" : "A16 reviewer owns disposition"],
    [zh ? `尚待处置 ${registered - confirmed - closed} 条` : `${registered - confirmed - closed} awaiting action`],
  ];
}

function pilotAssessmentNotes(assessment: PilotAssessment, mode: "report" | "decision", zh: boolean): string[][] {
  const decision = mode === "decision" ? assessment.decisions[0] : undefined;
  const evidence = decision?.evidence ?? assessment.evidence;
  if (!evidence || !assessment.batch) return [];
  return [
    [zh ? `隔离队列 ${assessment.batch.queue}` : `Isolated queue ${assessment.batch.queue}`],
    [zh ? `已登记 ${evidence.registered} 条样本` : `${evidence.registered} samples registered`,
      zh ? `已确认 ${evidence.draftsConfirmed} 个草稿` : `${evidence.draftsConfirmed} drafts confirmed`],
    decision ? [pilotDecisionText(decision.choice, zh)] : [zh ? `人工处置 ${evidence.manualResolved} 条` : `${evidence.manualResolved} resolved manually`],
    [zh ? `尚待处置 ${evidence.pending} 条` : `${evidence.pending} awaiting action`],
    [zh ? "由 A16 指定评审人决定" : "A16 reviewer decides"],
    [evidence.report
      ? zh ? `成效报告已确认 v${evidence.report.version}` : `Outcomes report accepted v${evidence.report.version}`
      : zh ? "成效报告待确认" : "Outcomes report awaits acceptance"],
  ];
}

function releaseNotes(view: ReleaseOverview, zh: boolean): string[][] {
  const packet = view.packet;
  const evidence = packet?.evidence ?? view.evidence;
  const role = (key: "business" | "it") => {
    const signed = view.signoffs.find(row => row.role === key);
    const label = zh ? key === "business" ? "业务签认" : "IT 签认" : key === "business" ? "Business sign-off" : "IT sign-off";
    return `${label} · ${signed ? signed.decision === "approve" ? zh ? "已同意" : "Approved" : zh ? "已退回" : "Returned" : zh ? "待签认" : "Pending"}`;
  };
  return [
    [zh ? `限定队列 ${view.batch?.queue ?? ""}` : `Authorized queue ${view.batch?.queue ?? ""}`],
    evidence ? [zh ? `候选版本 v${evidence.candidate.version}` : `Candidate v${evidence.candidate.version}`,
      zh ? `核对单版本 v${evidence.checklist.version}` : `Checklist v${evidence.checklist.version}`] : [],
    [releaseStateLabel(view.state, zh)],
    packet ? [zh ? `回退凭证 ${packet.rollbackRef}` : `Rollback evidence ${packet.rollbackRef}`] : [],
    [role("business"), role("it")],
    packet ? [zh ? `首批上限 ${packet.firstWaveLimit}` : `First-wave limit ${packet.firstWaveLimit}`] : [],
  ];
}

function handoffNotes(view: ReleaseOverview, code: keyof typeof followthroughStages, zh: boolean): string[][] {
  const actions: readonly string[] = followthroughStages[code];
  const events = view.followthrough.events.filter(event => actions.includes(event.action));
  const latest = events.at(-1);
  return [
    events.map(event => followthroughLabel(event.action, zh)),
    latest?.evidence.map(item => `${item.code} · v${item.version}`) ?? [],
    latest ? [zh ? `凭证 ${latest.receiptRef}` : `Receipt ${latest.receiptRef}`] : [],
    view.followthrough.evidenceChanged ? [zh ? "依据已变化，需核对" : "Evidence changed. Review required."] : [],
    [],
    view.followthrough.missingDeliverables.map(item => zh ? `${item} 固定版待确认` : `${item} awaits pinned approval`),
  ];
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, FileText, LayoutGrid, Repeat2 } from "lucide-react";
import { consultingDeliveryStages } from "@repo/contracts/consulting-delivery-catalog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { useProjectContentIndex } from "../project-content";
import { growthViewSub } from "./growth-worksheet";

export const NINGYUE_CONSULTING_PROJECT = "prj-b7dcca5e-3ea9-406f-abf8-626d84c1153b";
export const NINGYUE_A24_BOARD = "a7dc0838-15ba-492a-8ff8-e9683e1b8c5c";

const copy = {
  zh: {
    room: "咨询项目室", caseLabel: "合成验收案例", stage: "A24 · 续约与扩围",
    next: "下一步", decision: "在原范围续约并补证",
    rationale: "先确认净节时，再补齐新园区的数据授权和客户签认，作为扩围依据。",
    owner: "当前负责人", ops: "客户运营", handoff: "下一位接手", commercial: "商务负责人",
    missing: "扩围待补证", board: "继续白板共创", boards: "查看项目白板",
    outputs: "阶段成果",
    loop: "增长飞轮", prompt: "沿增长路径查看证据与待验证假设",
    evidence: "证据", hypothesis: "待验证假设", source: "查看 A24 成果依据", full: "打开飞轮工作区",
    signals: [
      ["兑现价值", "有样本", "EN-V1", "月报编制工时 40 → 29 小时", "一个园区、两期合成运营月报，观察到少用 11 小时。", "扣除额外复核和维护后，净节时还能保持吗？"],
      ["原范围续约", "待验证", "EN-V1", "月报工时对照", "当前样本仅覆盖编制工时，客户采纳与续约意愿待验证。", "持续使用带来的节时能否转化为续约意愿？"],
      ["跨园区复用", "待授权", "EN-P1", "跨园区复用授权", "既有数据授权仅覆盖原园区，新增园区授权与客户签认待补。", "取得新园区授权后，既有流程能否在当地保持净节时？"],
    ],
  },
  en: {
    room: "Consulting room", caseLabel: "Synthetic UAT case", stage: "A24 · Renewal and expansion",
    next: "Next step", decision: "Renew the current scope and gather evidence",
    rationale: "Confirm net savings, then obtain data authorization and customer sign-off for the new site.",
    owner: "Current owner", ops: "Client operations", handoff: "Next owner", commercial: "Commercial lead",
    missing: "Expansion evidence pending", board: "Continue on the shared board", boards: "View project boards",
    outputs: "Stage deliverables",
    loop: "Growth loop", prompt: "Explore evidence and hypotheses for each link",
    evidence: "Evidence", hypothesis: "Hypothesis to test", source: "Review the A24 source", full: "Open the growth workspace",
    signals: [
      ["Deliver value", "Sample available", "EN-V1", "Monthly reporting time: 40 → 29 hours", "One site and two synthetic reports showed 11 hours saved.", "Do net time savings hold after review and maintenance?"],
      ["Renew current scope", "To verify", "EN-V1", "Reporting time comparison", "The sample covers preparation time. Adoption and intent are pending.", "Do ongoing time savings translate into renewal intent?"],
      ["Reuse at a new site", "Authorization pending", "EN-P1", "Cross-site data authorization", "The current authorization covers the original site. New-site authorization and sign-off are pending.", "Can the new site reproduce net savings once authorized?"],
    ],
  },
} as const;

const a24Outputs = consultingDeliveryStages.at(-1)?.items.filter((item) => item.code.startsWith("A24-")) ?? [];

export function NingyueConsultingRoom({ projectId, tabHref }: {
  projectId: string;
  tabHref: (tab: string, sub?: string) => string;
}) {
  const { locale } = useI18n();
  const language = locale === "zh-CN" ? "zh" : "en";
  const c = copy[language];
  const index = useProjectContentIndex(projectId);
  const board = index.entries.find((entry) => entry.type === "whiteboard" && entry.id === NINGYUE_A24_BOARD);
  const [selected, setSelected] = useState(0);
  const [, , evidenceId, evidenceTitle, evidence, hypothesis] = c.signals[selected]!;
  const reportHref = tabHref("results", "delivery-A24-T24");

  return (
    <section data-testid="ningyue-consulting-room" aria-label={c.room} className="mx-auto grid w-full max-w-5xl gap-5 py-1 sm:py-3">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section aria-labelledby="consulting-next" className="flex min-w-0 flex-col rounded-lg border border-border bg-muted/25 p-5 sm:p-7">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 text-12">
            <span className="font-semibold text-primary">{c.stage}</span>
            <span className="text-muted-foreground">{c.caseLabel}</span>
          </div>
          <p className="mb-1 text-13 font-medium text-muted-foreground">{c.next}</p>
          <h2 id="consulting-next" className="text-24 font-semibold leading-tight tracking-tight sm:text-30">{c.decision}</h2>
          <p className="mt-3 max-w-md text-14 leading-relaxed text-muted-foreground">{c.rationale}</p>
          <dl className="my-5 flex flex-wrap items-center gap-4 border-y border-border py-4">
            <div><dt className="text-12 text-muted-foreground">{c.owner}</dt><dd className="text-14 font-medium">{c.ops}</dd></div>
            <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
            <div><dt className="text-12 text-muted-foreground">{c.handoff}</dt><dd className="text-14 font-medium">{c.commercial}</dd></div>
          </dl>
          <div className="mt-auto flex flex-wrap items-center gap-3">
            <Button asChild variant="primary"><Link href={board?.href ?? tabHref("content", "whiteboard")} data-testid="consulting-a24-board">
              <LayoutGrid className="size-4" aria-hidden="true" />{board ? c.board : c.boards}
            </Link></Button>
            <span className="text-12 text-muted-foreground">{c.missing}</span>
          </div>
        </section>

        <section aria-labelledby="consulting-outputs" className="rounded-lg border border-border p-5 sm:p-7">
          <h2 id="consulting-outputs" className="text-18 font-semibold">{c.outputs}</h2>
          <div className="mt-3 divide-y divide-border">
            {a24Outputs.map(({ code, title }) => (
              <Link key={code} href={tabHref("results", "delivery-" + code)} className="group flex items-center gap-3 py-4">
                <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-12 text-muted-foreground">{code}</span>
                  <span className="block text-14 font-medium transition-colors group-hover:text-primary">{title[language]}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>
      </div>

      <details className="group rounded-lg border border-border" data-testid="consulting-growth-details">
        <summary className="flex cursor-pointer list-none items-center gap-3 p-5 sm:px-7">
          <Repeat2 className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-18 font-semibold">{c.loop}</span>
            <span className="block text-13 text-muted-foreground">{c.prompt}</span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="grid gap-4 border-t border-border p-5 sm:px-7">
          <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label={c.loop}>
            {c.signals.map(([node, state], i) => (
              <button key={node} type="button" aria-pressed={i === selected} onClick={() => setSelected(i)}
                className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-border px-3 py-2.5 text-start aria-pressed:border-primary aria-pressed:bg-muted">
                <span><span className="block text-14 font-medium">{node}</span><span className="block text-12 text-muted-foreground">{state}</span></span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="grid gap-4 rounded-md bg-muted/40 p-4 sm:grid-cols-2" aria-live="polite">
            <div>
              <p className="text-12 font-medium text-muted-foreground">{c.evidence} · {evidenceId}</p>
              <h3 className="mt-1 text-16 font-semibold">{evidenceTitle}</h3>
              <p className="mt-1 text-13 text-muted-foreground">{evidence}</p>
            </div>
            <div>
              <p className="text-12 font-medium text-muted-foreground">{c.hypothesis}</p>
              <p className="mt-1 text-14 leading-relaxed">{hypothesis}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild><Link href={reportHref}><BookOpen className="size-4" aria-hidden="true" />{c.source}</Link></Button>
            <Button variant="ghost" size="sm" asChild><Link href={tabHref("growth", growthViewSub("facilitate", "review"))}>{c.full}</Link></Button>
          </div>
        </div>
      </details>
    </section>
  );
}

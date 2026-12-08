"use client";

import Link from "next/link";
import { ArrowRight, BookOpen, FileText, LayoutGrid } from "lucide-react";
import { consultingDeliveryStages } from "@repo/contracts/consulting-delivery-catalog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { useProjectContentIndex } from "../project-content";
import { consultingDeliveryPaper } from "../delivery/delivery-paper";
import { deliveryOverviewSub } from "../delivery/project-delivery-review";
import {
  CHENGHAI_MAAU_BOARD, chenghaiActivities, chenghaiCaseEvidencePending, chenghaiStageBoards,
} from "./chenghai-consulting-case";
import { growthViewSub } from "./growth-worksheet";

type TabHref = (tab: string, sub?: string) => string;

export function ChenghaiConsultingRoom({ projectId, sub, tabHref }: {
  projectId: string;
  sub: string | null;
  tabHref: TabHref;
}) {
  const { locale } = useI18n();
  const language = locale === "zh-CN" ? "zh" : "en";
  const zh = language === "zh";
  const { entries } = useProjectContentIndex(projectId);
  const step = chenghaiActivities.find(({ code }) => sub === `consulting-${code}`) ?? chenghaiActivities[0]!;
  const stage = consultingDeliveryStages.find(({ start, end }) => start <= step.code && step.code <= end)!;
  const outputs = stage.items.filter(({ code }) => code.startsWith(`${step.code}-`));
  const boardId = chenghaiStageBoards[stage.id - 1];
  const board = entries.find(entry => entry.type === "whiteboard" && entry.id === boardId);
  const maauBoard = entries.find(entry => entry.type === "whiteboard" && entry.id === CHENGHAI_MAAU_BOARD);
  const hrefForStep = (code: string) => tabHref("growth", `consulting-${code}`);
  const following = chenghaiActivities[chenghaiActivities.indexOf(step) + 1];
  const outputCount = consultingDeliveryStages.reduce((total, phase) => total + phase.items.length, 0);
  const pending = zh ? "案例待补证" : "Case evidence pending";

  return (
    <section aria-label={zh ? "咨询项目室" : "Consulting room"} lang="zh-CN" className="mx-auto grid w-full max-w-5xl gap-5 py-1 sm:py-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-24 font-semibold">{zh ? "澄海零售咨询路线" : "Chenghai Retail consulting route"}</h2>
        <Button asChild variant="outline">
          <Link href={tabHref("results", deliveryOverviewSub)}>{zh ? `全部 ${outputCount} 项成果` : `All ${outputCount} deliverables`}</Link>
        </Button>
      </header>
      <nav aria-label={zh ? "A01–A24 咨询步骤" : "A01–A24 consulting steps"} className="flex flex-wrap gap-x-4 gap-y-3 rounded-lg border border-border p-4">
        {consultingDeliveryStages.map(phase => (
          <div key={phase.id}>
            <p className="mb-1 text-12 text-muted-foreground">{phase.title[language]}</p>
            <div className="flex flex-wrap gap-1">
              {chenghaiActivities.filter(({ code }) => phase.start <= code && code <= phase.end).map(activity => (
                <Button key={activity.code} size="sm" variant={activity === step ? "primary" : "ghost"} asChild>
                  <Link href={hrefForStep(activity.code)} aria-label={`${activity.code} ${activity.title}`} aria-current={activity === step ? "step" : undefined}>
                    {activity.code}
                  </Link>
                </Button>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section aria-labelledby="consulting-next" className="flex min-w-0 flex-col rounded-lg border border-border bg-muted/25 p-5 sm:p-7">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 text-12">
            <span className="font-semibold text-primary">{step.code} · {step.title}</span>
            <span className="text-muted-foreground">{zh ? "合成验收案例" : "Synthetic UAT case"}</span>
          </div>
          <p className="mb-1 text-13 font-medium text-muted-foreground">{zh ? "下一步" : "Next step"}</p>
          <h3 id="consulting-next" className="text-24 font-semibold leading-tight tracking-tight sm:text-30">{step.next}</h3>
          <dl className="my-5 border-y border-border py-4">
            <dt className="text-12 text-muted-foreground">{zh ? "负责角色" : "Responsible role"}</dt>
            <dd className="text-14 font-medium">{step.owner}</dd>
          </dl>
          <div className="mt-auto flex flex-wrap items-center gap-2">
            <Button asChild variant="primary">
              <Link href={board?.href ?? tabHref("content", "whiteboard")}>
                <LayoutGrid className="size-4" aria-hidden="true" />{board ? (zh ? "打开阶段协作白板" : "Open stage board") : (zh ? "查看项目白板" : "View project boards")}
              </Link>
            </Button>
            {step.code === "A11" && maauBoard && <Button asChild variant="outline">
              <Link href={maauBoard.href}>{zh ? "打开 A1 MAAU 共创画布" : "Open A1 MAAU workshop canvas"}</Link>
            </Button>}
            {following && <Button asChild variant="ghost">
              <Link href={hrefForStep(following.code)}>{zh ? "下一步骤" : "Next activity"} {following.code} <ArrowRight className="size-4" aria-hidden="true" /></Link>
            </Button>}
          </div>
        </section>

        <section aria-labelledby="consulting-outputs" className="rounded-lg border border-border p-5 sm:p-7">
          <h3 id="consulting-outputs" className="text-18 font-semibold">{zh ? "本步骤成果" : "Activity deliverables"}</h3>
          <div className="mt-3 divide-y divide-border">
            {outputs.map(({ code, title }) => (
              <Link key={code} href={tabHref("results", `delivery-${code}`)} className="group flex items-center gap-3 py-4">
                <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-12 text-muted-foreground">{code} · {consultingDeliveryPaper(code)}{chenghaiCaseEvidencePending(code) && ` · ${pending}`}</span>
                  <span className="block text-14 font-medium transition-colors group-hover:text-primary">{title[language]}{code === "A11-T11" && " · MAAU"}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>
      </div>

      <details className="rounded-lg border border-border p-5 sm:px-7">
        <summary className="cursor-pointer text-18 font-semibold">{zh ? "增长飞轮" : "Growth loop"}</summary>
        <div className="mt-4 space-y-3">
          <p className="text-14">{zh ? "20 条合成工单的首响中位数从 12 分钟降到 8 分钟，草稿可用率为 80%。" : "Across 20 synthetic tickets, median first response moved from 12 to 8 minutes and 80% of drafts were usable."}</p>
          <p className="text-14 text-muted-foreground">{zh ? "待验证假设：更快的首响能否改善首次解决率和复购？" : "Hypothesis: can faster first responses improve first-contact resolution and repeat purchases?"}</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline"><Link href={tabHref("results", "delivery-A08-T08")}><BookOpen className="size-4" aria-hidden="true" />{zh ? "查看指标基线" : "Review the baseline"}</Link></Button>
            <Button asChild size="sm" variant="ghost"><Link href={tabHref("growth", growthViewSub("facilitate", "loop"))}>{zh ? "打开飞轮工作区" : "Open the growth workspace"}</Link></Button>
          </div>
        </div>
      </details>
    </section>
  );
}

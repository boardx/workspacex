"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function GuidedResearchReportWorkspace({ actions, contents, document, metrics, limitation }: {
  actions: React.ReactNode;
  contents: React.ReactNode;
  document: React.ReactNode;
  metrics: React.ReactNode;
  limitation: React.ReactNode;
}) {
  const { t } = useI18n();
  const [contentsOpen, setContentsOpen] = React.useState(false);
  const contentsId = React.useId();
  return <section className="space-y-5" data-testid="guided-research-report-workspace" data-reference-layout="report-document">
    {actions && <div className="flex flex-wrap justify-end gap-3">{actions}</div>}
    <div className="grid min-w-0 gap-5 xl:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="min-w-0 px-2 py-4 xl:self-start xl:[@media(min-height:28rem)]:sticky xl:[@media(min-height:28rem)]:top-20 xl:[@media(min-height:28rem)]:max-h-[calc(100dvh-7rem)] xl:[@media(min-height:28rem)]:overflow-y-auto" data-testid="guided-research-report-contents"><h2 className="hidden text-sm font-semibold xl:block">{t("research.report.contentsLabel")}</h2><Button variant="ghost" className="w-full justify-between text-base font-semibold xl:hidden" aria-expanded={contentsOpen} aria-controls={contentsId} onClick={() => setContentsOpen(!contentsOpen)}>{t("research.report.contentsLabel")}<ChevronDown aria-hidden className={cn("size-4 transition-transform", contentsOpen && "rotate-180")} /></Button><div id={contentsId} className={cn("mt-3 min-w-0 break-words text-sm leading-relaxed xl:block [&_a]:break-words", !contentsOpen && "hidden")}>{contents}</div></aside>
      <div className="min-w-0 mx-auto w-full max-w-5xl rounded-3xl border bg-card p-5 sm:px-12 sm:py-6 lg:px-16" data-testid="guided-research-report-body">{metrics && <div data-testid="guided-research-report-metrics" className="mb-6 rounded-lg border bg-muted/20 p-5">{metrics}</div>}{document}{limitation && <div data-testid="guided-research-report-limitation" className="mt-6 border-t pt-5">{limitation}</div>}</div>
    </div>
  </section>;
}

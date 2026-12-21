"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import { Textarea } from "@/components/ui/textarea";
import { ArrowRight, ChevronDown, Lightbulb } from "lucide-react";
import { WorkflowActionButton, WorkflowActionBar } from "./research-workflow-actions";
import { Card, CardContent } from "@/components/ui/card";
import { ResearchPrototypeTips } from "./research-prototype-tips";

export function GuidedResearchEntryPanel({
  brief,
  onContinue,
  disabled,
  loading = false,
}: {
  brief: React.ReactNode;
  onContinue: () => void;
  disabled: boolean;
  loading?: boolean;
}) {
  const { t } = useI18n();
  return <section className="space-y-3" data-testid="guided-research-import-panel" data-reference-layout="intake-workspace">
    <div className="mx-auto max-w-3xl space-y-6 px-2 pt-6 sm:px-3 sm:pt-12">
      <h2 className="text-center text-2xl font-medium tracking-tight sm:text-3xl">{t("research.intake.heading")}</h2>
      <Card className="rounded-3xl border-0 shadow-md">
        <CardContent className="space-y-4 p-4 sm:p-6">
          <div className="[&_textarea]:min-h-24 [&_textarea]:border-0 [&_textarea]:shadow-none">{brief}</div>
          <WorkflowActionBar placement="footer" className="mt-auto" data-testid="research-intake-actions"><WorkflowActionButton variant="primary" className="research-start rounded-full h-auto min-h-11 min-w-0 max-w-full whitespace-normal py-2" loading={loading} disabled={disabled} icon={<ArrowRight className="size-4" aria-hidden />} onClick={onContinue}>{t("research.intake.next")}</WorkflowActionButton></WorkflowActionBar>
        </CardContent>
      </Card>
      <details className="group text-sm text-muted-foreground">
        <summary className="mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-full px-4 transition-colors hover:bg-muted focus-visible:outline-ring">
          <Lightbulb className="size-4" aria-hidden />{t("research.tips.heading")}<ChevronDown className="size-4 motion-safe:transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <ResearchPrototypeTips embedded />
      </details>
    </div>
  </section>;
}

export function ResearchBriefField({ value, limit, busy, disabled, change, submit }: {
  value: string; limit: number; busy: boolean; disabled: boolean;
  change: (value: string) => void; submit: () => void;
}) {
  const { t } = useI18n();
  const [expanded, expand] = React.useState(false);
  const [overflow, warn] = React.useState(false);
  const id = React.useId();
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const blank = !value.trim();
  const long = value.length > 240 || value.split("\n").length > 4;
  return <div className="mt-3 space-y-2">
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={id} className="text-sm font-medium">{t("research.live.requirements")}</label>
      {(long || expanded) && <button type="button" aria-expanded={expanded} aria-controls={id}
        className="min-h-10 text-sm text-muted-foreground transition-colors hover:text-foreground"
        onClick={() => { expand(!expanded); ref.current?.focus(); }}>{t(expanded ? "research.goal.fold" : "research.goal.expand")}</button>}
    </div>
    <Textarea ref={ref} id={id} placeholder={t("research.live.requirementsPlaceholder")}
      className={"resize-y bg-muted/40 p-3 text-base leading-7 " + (expanded ? "h-[45dvh]" : "h-32")}
      maxLength={limit} disabled={busy} value={value} aria-describedby={id + "-hint"}
      aria-invalid={blank && value.length > 0} aria-keyshortcuts="Meta+Enter Control+Enter"
      onPaste={event => {
        const field = event.currentTarget;
        if (value.length + event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n").length - (field.selectionEnd - field.selectionStart) > limit) {
          event.preventDefault(); warn(true);
        }
      }}
      onKeyDown={event => {
        if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        if (!disabled && !busy && !blank && !event.repeat) submit();
      }}
      onChange={event => { warn(false); change(event.target.value); }} />
    <div id={id + "-hint"} className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
      {overflow || blank ? <span role="status">{t(overflow ? "research.goal.paste" : "research.goal.blank")}</span>
        : <span className="hidden sm:inline">{t("research.goal.shortcut")}</span>}
      <span className={"ml-auto tabular-nums " + (value.length >= limit * 0.95 ? "font-medium text-foreground" : "")}>{value.length} / {limit}</span>
    </div>
  </div>;
}

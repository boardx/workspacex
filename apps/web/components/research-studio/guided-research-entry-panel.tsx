"use client";
import { useI18n } from "@/lib/i18n/provider";

import type * as React from "react";
import { ArrowRight } from "lucide-react";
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
    <div className="mx-auto max-w-3xl space-y-6 px-3 pt-10 sm:pt-24">
      <h2 className="text-center text-2xl font-medium tracking-tight sm:text-3xl">{t("research.intake.heading")}</h2>
      <Card className="rounded-3xl border-0 shadow-md">
        <CardContent className="space-y-4 p-5">
          <div className="[&_textarea]:min-h-24 [&_textarea]:border-0 [&_textarea]:shadow-none">{brief}</div>
          <WorkflowActionBar placement="footer" className="mt-auto" data-testid="research-intake-actions"><WorkflowActionButton variant="primary" className="research-start rounded-full h-auto min-h-9 min-w-0 max-w-full whitespace-normal py-2" loading={loading} disabled={disabled} icon={<ArrowRight className="size-4" aria-hidden />} onClick={onContinue}>{t("research.intake.next")}</WorkflowActionButton></WorkflowActionBar>
        </CardContent>
      </Card>
      <details className="text-sm text-muted-foreground">
        <summary className="mx-auto w-fit cursor-pointer">{t("research.tips.heading")}</summary>
        <ResearchPrototypeTips />
      </details>
    </div>
  </section>;
}

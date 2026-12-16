"use client";

import * as React from "react";
import { BrainCircuit, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n/provider";
import { ProjectBrainPanel } from "./project-brain-panel";
import { ProjectEvidenceSection } from "./project-evidence-section";
import { ProjectBrainWorkspace } from "./project-brain/project-brain-workspace";

export function TabBrain({
  projectId,
  evidenceId,
  canAdopt,
}: {
  projectId: string;
  evidenceId?: string;
  canAdopt: boolean;
}) {
  const { locale } = useI18n();
  const isEn = locale === "en";
  const [showInlineA1, setShowInlineA1] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("view") === "a1") {
      setShowInlineA1(true);
    }
  }, []);

  return (
    <div className="flex flex-col" data-testid="project-brain-tab">
      <div className="mx-auto w-full max-w-5xl px-4 pt-4 sm:px-6 sm:pt-6">
        <Card
          className="mb-4 flex flex-wrap items-center justify-between gap-3 p-4"
          data-testid="project-brain-a1-launch-banner"
        >
          <div className="flex items-start gap-2.5">
            <BrainCircuit aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div>
              <h3 className="text-13 font-semibold text-card-foreground">
                {isEn
                  ? "Project Brain A1 Consulting Canvas & 30-Step Method Workspace"
                  : "Project Brain A1 物理咨询画布与 30 步方法工作台"}
              </h3>
              <p className="text-11 text-muted-foreground">
                {isEn
                  ? "ISO A1 841×594mm landscape board, 6 typed sticky notes, Co-Creation Desk, 09.2/09.3 zero-AI gates, and A1 PDF export."
                  : "ISO A1 841×594mm 横版画布、六色语义便利贴、私人共创工作台、09.2/09.3 零模型硬门禁与 A1 横版 PDF 导出。"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="project-brain-toggle-inline-a1"
              onClick={() => setShowInlineA1((v) => !v)}
            >
              {showInlineA1
                ? isEn
                  ? "Show Classic Reasoning & Evidence"
                  : "切回经典推演与证据视图"
                : isEn
                  ? "Preview Inline A1 Workspace"
                  : "内联展开 A1 咨询工作台"}
            </Button>

            <Button asChild size="sm" variant="primary">
              <a
                href={`/projects/${encodeURIComponent(projectId)}/brain`}
                data-testid="project-brain-open-fullscreen-a1"
              >
                <span>
                  {isEn
                    ? "Open Fullscreen Project Brain A1 Canvas"
                    : "进入 Project Brain A1 咨询画布"}
                </span>
                <ExternalLink aria-hidden className="h-3.5 w-3.5" />
              </a>
            </Button>
          </div>
        </Card>
      </div>

      {showInlineA1 ? (
        <div className="min-h-dvh w-full" data-testid="project-brain-inline-a1-container">
          <ProjectBrainWorkspace projectId={projectId} />
        </div>
      ) : (
        <>
          <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
            <ProjectBrainPanel projectId={projectId} canAdopt={canAdopt} />
          </div>
          <ProjectEvidenceSection projectId={projectId} evidenceId={evidenceId} />
        </>
      )}
    </div>
  );
}

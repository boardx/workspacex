"use client";

import * as React from "react";
import type * as CIB from "@repo/contracts/consulting-io-board";
import {
  Code2,
  Download,
  LayoutTemplate,
  Maximize2,
  Minimize2,
  RefreshCw,
} from "lucide-react";
import {
  CanvasStage,
  type CanvasStageHandle,
} from "@/components/canvas/canvas-stage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  CONSULTING_FABRIC_TEMPLATE_CATALOG,
  buildConsultingTemplateMarkdown,
  ensureConsultingFabricTemplatesRegistered,
  getDefaultConsultingTemplateKeyForStage,
} from "./consulting-fabric-templates";

export interface ConsultingFabricMarkdownStudioProps {
  readonly isZh: boolean;
  readonly stageOrder: number;
  readonly projectTitle: string;
  readonly industryLabel: string;
  readonly stageQuestion: string;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly isExpanded: boolean;
  readonly onToggleExpand: () => void;
}

export function ConsultingFabricMarkdownStudio({
  isZh,
  stageOrder,
  projectTitle,
  industryLabel,
  stageQuestion,
  stickies,
  isExpanded,
  onToggleExpand,
}: ConsultingFabricMarkdownStudioProps) {
  const stageRef = React.useRef<CanvasStageHandle>(null);
  const [ready, setReady] = React.useState(false);
  const [templateKey, setTemplateKey] = React.useState<string>(() =>
    getDefaultConsultingTemplateKeyForStage(stageOrder),
  );
  const [showMarkdownSource, setShowMarkdownSource] = React.useState(false);
  const [zoom, setZoom] = React.useState(1);
  const [customEdited, setCustomEdited] = React.useState(false);

  React.useEffect(() => {
    ensureConsultingFabricTemplatesRegistered();
    setReady(true);
  }, []);

  React.useEffect(() => {
    setTemplateKey(getDefaultConsultingTemplateKeyForStage(stageOrder));
    setCustomEdited(false);
  }, [stageOrder]);

  const generatedMarkdown = React.useMemo(
    () =>
      buildConsultingTemplateMarkdown({
        templateKey,
        projectTitle,
        industryLabel,
        stageQuestion,
        stickies,
        currentStageOrder: stageOrder,
      }),
    [
      templateKey,
      projectTitle,
      industryLabel,
      stageQuestion,
      stickies,
      stageOrder,
    ],
  );

  const [markdown, setMarkdown] = React.useState<string>(generatedMarkdown);

  React.useEffect(() => {
    if (!customEdited) {
      setMarkdown(generatedMarkdown);
    }
  }, [generatedMarkdown, customEdited]);

  const handleSelectTemplate = (nextKey: string) => {
    setTemplateKey(nextKey);
    setCustomEdited(false);
  };

  const handleExportPng = () => {
    const pic = stageRef.current?.exportPNG({ multiplier: 2 });
    if (!pic) return;
    const link = document.createElement("a");
    link.href = pic.dataUrl;
    link.download = `workspacex-${templateKey}-step${stageOrder}.png`;
    link.click();
  };

  const activeMeta = CONSULTING_FABRIC_TEMPLATE_CATALOG.find(
    (item) => item.key === templateKey,
  );

  return (
    <div
      className="space-y-3"
      data-testid="consulting-fabric-markdown-studio"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-muted/60 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1 text-11 font-semibold text-muted-foreground">
            <LayoutTemplate className="h-3.5 w-3.5" aria-hidden="true" />
            {isZh ? "模板：" : "Template:"}
          </span>
          {CONSULTING_FABRIC_TEMPLATE_CATALOG.map((item) => {
            const active = item.key === templateKey;
            return (
              <button
                key={item.key}
                type="button"
                data-testid={`fabric-tpl-${item.key}`}
                onClick={() => handleSelectTemplate(item.key)}
                className={cn(
                  "rounded-control px-2.5 py-1 text-11 font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "border border-border bg-card text-muted-foreground hover:bg-muted hover:text-card-foreground",
                )}
              >
                {isZh ? item.titleZh : item.titleEn}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={showMarkdownSource ? "primary" : "outline"}
            className="h-7 rounded-control px-2.5 text-11"
            data-testid="toggle-fabric-markdown-source"
            onClick={() => setShowMarkdownSource((v) => !v)}
          >
            <Code2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            {isZh
              ? showMarkdownSource
                ? "隐藏源码"
                : "Markdown 源码"
              : showMarkdownSource
                ? "Hide Source"
                : "Markdown Source"}
          </Button>
          {customEdited && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 rounded-control px-2.5 text-11"
              onClick={() => {
                setCustomEdited(false);
                setMarkdown(generatedMarkdown);
              }}
            >
              <RefreshCw className="mr-1 h-3 w-3" aria-hidden="true" />
              {isZh ? "同步步骤数据" : "Sync Board"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 rounded-control px-2.5 text-11"
            data-testid="export-fabric-template-png"
            onClick={handleExportPng}
          >
            <Download className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            {isZh ? "高清 PNG" : "Export PNG"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 rounded-control px-2 text-11"
            onClick={onToggleExpand}
          >
            {isExpanded ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {activeMeta && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-11 text-muted-foreground">
          <span>
            <strong className="font-semibold text-card-foreground">
              {isZh ? activeMeta.titleZh : activeMeta.titleEn}
            </strong>
            {" · "}
            {isZh ? activeMeta.subtitleZh : activeMeta.subtitleEn}
          </span>
          <Badge tone="neutral">
            {isZh
              ? "fabric-markdown 双向驱动 · 固定 4:3 便利贴"
              : "fabric-markdown live sync · 4:3 stickies"}
          </Badge>
        </div>
      )}

      <div
        className={cn(
          "grid gap-3",
          showMarkdownSource ? "grid-cols-1 lg:grid-cols-12" : "grid-cols-1",
        )}
      >
        <div
          className={cn(
            "relative overflow-hidden rounded-container border border-border bg-card transition-all",
            isExpanded ? "h-[76vh] min-h-[560px]" : "h-[520px] min-h-[460px]",
            showMarkdownSource ? "lg:col-span-8" : "col-span-1",
          )}
          data-testid="fabric-markdown-canvas-stage-wrap"
        >
          {ready ? (
            <CanvasStage
              key={templateKey}
              ref={stageRef}
              readOnly={false}
              tool="select"
              zoom={zoom}
              onZoomChange={setZoom}
              markdown={markdown}
              fitOnLoad
              onMarkdownChange={(next) => {
                setCustomEdited(true);
                setMarkdown(next);
              }}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-13 text-muted-foreground">
              {isZh
                ? "正在初始化 fabric-markdown 模板画布…"
                : "Initializing canvas…"}
            </div>
          )}
        </div>

        {showMarkdownSource && (
          <div className="flex flex-col rounded-container border border-border bg-muted/50 p-3 lg:col-span-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-12 font-semibold text-card-foreground">
                {isZh
                  ? "Markdown 源码（双向实时渲染）"
                  : "Live Markdown Source"}
              </span>
              <span className="text-11 text-muted-foreground">
                ```canvas
              </span>
            </div>
            <Textarea
              data-testid="fabric-markdown-source-textarea"
              value={markdown}
              onChange={(e) => {
                setCustomEdited(true);
                setMarkdown(e.target.value);
              }}
              className="min-h-[420px] flex-1 resize-none rounded-card border-border bg-card font-mono text-12 leading-relaxed text-card-foreground"
            />
          </div>
        )}
      </div>
    </div>
  );
}

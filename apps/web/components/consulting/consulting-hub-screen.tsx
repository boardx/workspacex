"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CONSULTING_SECTOR_CATALOG,
  STANDARD_IO_TEMPLATES,
  type ConsultingScopePreset,
  type ConsultingSectorCode,
} from "@repo/contracts/consulting-io-board";
import {
  ArrowRight,
  Compass,
  Layers,
  Plus,
  ShieldAlert,
  Sparkles,
  StickyNote,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOptionalSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import { bootstrapConsultingWorkbench } from "@/lib/live-consulting-io-board";
import {
  createProject,
  listProjects,
  type ProjectListItem,
} from "@/lib/live-projects";

const SCOPE_PRESET_LABELS: Record<
  ConsultingScopePreset,
  { readonly zh: string; readonly en: string; readonly badge: string }
> = {
  diagnostic_selection: {
    zh: "诊断选题（阶段 01/02/04）",
    en: "Diagnostic & Scenario Selection",
    badge: "9 Steps",
  },
  controlled_pilot: {
    zh: "受控试点（阶段 01–07）",
    en: "Controlled Sandbox Pilot",
    badge: "21 Steps",
  },
  client_handover: {
    zh: "交到客户（阶段 01–09）",
    en: "Release & Client Takeover",
    badge: "27 Steps",
  },
  full_transformation: {
    zh: "全程 AI 原生转型（阶段 01–10）",
    en: "Full AI-Native Transformation",
    badge: "30 Steps",
  },
};

export function ConsultingHubScreen() {
  const router = useRouter();
  const session = useOptionalSession();
  const { locale } = useI18n();
  const isZh = locale !== "en";
  const orgId = session?.session?.currentOrgId ?? "";

  const [projects, setProjects] = React.useState<ProjectListItem[] | null>(null);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const [engagementTitle, setEngagementTitle] = React.useState<string>(
    "云屿旅宿湖滨店 · 金卡延退 AI 转型试点",
  );
  const [clientName, setClientName] = React.useState<string>("云屿旅宿 · 湖滨店");
  const [sectorCode, setSectorCode] = React.useState<ConsultingSectorCode>("S01");
  const [scopePreset, setScopePreset] =
    React.useState<ConsultingScopePreset>("full_transformation");
  const [creating, setCreating] = React.useState<boolean>(false);
  const [createError, setCreateError] = React.useState<string | null>(null);

  const loadEngagementProjects = React.useCallback(async (targetOrgId: string) => {
    if (!targetOrgId) {
      setProjects([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const list = await listProjects(targetOrgId);
      setProjects(list.filter((item) => item.status === "active"));
    } catch {
      setLoadError(
        isZh
          ? "读取组织咨询项目列表失败，请稍后重试或直接进入演练工作台。"
          : "Failed to load consulting engagements. Please retry.",
      );
      setProjects([]);
    } finally {
      setLoading(false);
    }
  }, [isZh]);

  React.useEffect(() => {
    void loadEngagementProjects(orgId);
  }, [orgId, loadEngagementProjects]);

  const selectedSector =
    CONSULTING_SECTOR_CATALOG.find((s) => s.code === sectorCode) ??
    CONSULTING_SECTOR_CATALOG[0]!;

  const handleCreateEngagement = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creating) return;
    const trimmedTitle = engagementTitle.trim();
    if (!trimmedTitle) {
      setCreateError(
        isZh ? "请输入咨询项目名称。" : "Please enter an engagement title.",
      );
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await createProject({
        orgId: orgId || "org-default",
        name: trimmedTitle,
        kind: "general",
        blueprintVersionId: null,
      });
      await bootstrapConsultingWorkbench(created.id, {
        title: trimmedTitle,
        clientName: clientName.trim() || "Enterprise Client",
        sectorCode,
        scopePreset,
        seedStarterStickies: true,
      });
      router.push(`/consulting/${encodeURIComponent(created.id)}`);
    } catch {
      setCreateError(
        isZh
          ? "创建咨询项目失败，请确认当前组织会话权限后重试。"
          : "Could not create consulting engagement. Check organization permissions and retry.",
      );
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-primary">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-card-foreground">
                {isZh
                  ? "AI 原生转型咨询中心（Consulting Workbench）"
                  : "AI-Native Transformation Consulting Hub"}
              </h1>
              <p className="text-sm text-muted-foreground">
                {isZh
                  ? "独立于教育版 AIDT Studio：以 6 张简化标准化 I/O 便利贴模板连接人×AI×跨团队共创，并投射至可视化 Board 驱动决策。"
                  : "Standalone consulting hub: 6 standardized I/O sticky templates connecting Human-AI co-creation and Board visual decision support."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">
              {isZh ? "10 行业方法包" : "10 Industry Packs"}
            </Badge>
            <Badge tone="ai">
              {isZh ? "6 张标准 I/O 模板" : "6 Standard I/O Cards"}
            </Badge>
            <Badge tone="outline">
              {isZh ? "三透镜决策 Board" : "3-Lens Visual Board"}
            </Badge>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="flex flex-col gap-4 border-border bg-card p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-card-foreground">
              {isZh ? "新建 AI 原生转型咨询项目" : "Start New Consulting Engagement"}
            </h2>
            <Badge tone="outline">{selectedSector.code}</Badge>
          </div>

          <form onSubmit={handleCreateEngagement} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="consulting-engagement-title">
                {isZh ? "项目委托名称" : "Engagement Title"}
              </Label>
              <Input
                id="consulting-engagement-title"
                data-testid="consulting-title-input"
                value={engagementTitle}
                onChange={(e) => setEngagementTitle(e.target.value)}
                placeholder={isZh ? "例如：某连锁酒店延迟退房人机协同试点" : "Engagement title"}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="consulting-client-name">
                {isZh ? "客户组织 / 现场单元" : "Client Organization / Site"}
              </Label>
              <Input
                id="consulting-client-name"
                data-testid="consulting-client-input"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder={isZh ? "例如：云屿旅宿 · 湖滨店" : "Client organization"}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>{isZh ? "选择行业方法包（含行业红线）" : "Select Industry Method Pack"}</Label>
              <div
                role="group"
                aria-label={isZh ? "行业方法包选择" : "Industry pack selector"}
                className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2"
              >
                {CONSULTING_SECTOR_CATALOG.map((sector) => {
                  const active = sector.code === sectorCode;
                  return (
                    <Button
                      key={sector.code}
                      type="button"
                      size="sm"
                      variant={active ? "primary" : "outline"}
                      data-testid={`sector-btn-${sector.code}`}
                      onClick={() => setSectorCode(sector.code)}
                      className="h-auto justify-start py-2 text-left"
                    >
                      <span className="truncate text-xs font-medium">
                        {sector.code} · {isZh ? sector.name.zh : sector.name.en}
                      </span>
                    </Button>
                  );
                })}
              </div>
              <div className="rounded-lg border border-border bg-muted p-2.5 text-xs text-muted-foreground">
                <div className="flex items-center gap-1.5 font-medium text-card-foreground">
                  <ShieldAlert className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                  <span>{isZh ? "本行业 AI 硬禁令：" : "Sector Guardrail:"}</span>
                </div>
                <p className="mt-1">
                  {isZh
                    ? selectedSector.hardProhibitions.zh
                    : selectedSector.hardProhibitions.en}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>{isZh ? "委托范围预设" : "Engagement Scope Preset"}</Label>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {(Object.keys(SCOPE_PRESET_LABELS) as ConsultingScopePreset[]).map(
                  (preset) => {
                    const meta = SCOPE_PRESET_LABELS[preset];
                    const active = scopePreset === preset;
                    return (
                      <Button
                        key={preset}
                        type="button"
                        size="sm"
                        variant={active ? "secondary" : "outline"}
                        onClick={() => setScopePreset(preset)}
                        className="justify-between text-xs"
                      >
                        <span className="truncate">{isZh ? meta.zh : meta.en}</span>
                        <span className="ml-1 opacity-75">{meta.badge}</span>
                      </Button>
                    );
                  },
                )}
              </div>
            </div>

            {createError && (
              <p
                role="alert"
                data-testid="err-consulting-create"
                className="text-xs text-destructive"
              >
                {createError}
              </p>
            )}

            <Button
              type="submit"
              variant="primary"
              disabled={creating}
              data-testid="consulting-create-submit"
              className="w-full gap-2"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>
                {creating
                  ? isZh
                    ? "正在初始化标准化便利贴与决策 Board..."
                    : "Bootstrapping standardized I/O board..."
                  : isZh
                    ? "创建并进入咨询决策 Board"
                    : "Create & Open Decision Board"}
              </span>
            </Button>
          </form>
        </Card>

        <div className="flex flex-col gap-6 lg:col-span-7">
          <Card className="flex flex-col gap-4 border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="text-base font-semibold text-card-foreground">
                  {isZh ? "已有项目 · 进入咨询 I/O 决策工作台" : "Active Projects · Open Consulting Board"}
                </h2>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadEngagementProjects(orgId)}
                disabled={loading}
                className="transition-colors hover:bg-muted"
              >
                {isZh ? "刷新列表" : "Refresh"}
              </Button>
            </div>

            {loadError && (
              <p
                role="alert"
                data-testid="err-consulting-hub"
                className="text-sm text-destructive"
              >
                {loadError}
              </p>
            )}

            {loading ? (
              <div data-testid="loading" className="flex flex-col gap-3 animate-pulse">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="h-14 rounded-lg bg-muted" />
                ))}
              </div>
            ) : !projects || projects.length === 0 ? (
              <div
                data-testid="empty"
                className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-10 text-center"
              >
                <StickyNote className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">
                  {isZh
                    ? "当前组织暂无进行中的项目，可在左侧一键创建首个 AI 原生转型咨询项目。"
                    : "No active engagements yet. Create your first AI transformation consulting engagement on the left."}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {projects.slice(0, 8).map((proj) => (
                  <Link
                    key={proj.id}
                    href={`/consulting/${encodeURIComponent(proj.id)}`}
                    data-testid={`consulting-project-link-${proj.id}`}
                    className="group flex items-center justify-between rounded-lg border border-border bg-background p-3.5 transition-colors hover:border-primary hover:bg-muted"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate text-sm font-medium text-card-foreground">
                        {proj.name}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {isZh ? "打开标准化 I/O 便利贴 & Board" : "Open I/O Stickies & Board"}
                      </p>
                    </div>
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                      aria-hidden="true"
                    />
                  </Link>
                ))}
              </div>
            )}
          </Card>

          <Card className="flex flex-col gap-3 border-border bg-card p-5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
              <h2 className="text-base font-semibold text-card-foreground">
                {isZh
                  ? "全流程简化标准化的 6 张输入/输出（I/O）便利贴模板"
                  : "6 Simplified Standardized Input/Output Sticky Templates"}
              </h2>
            </div>
            <p className="text-xs text-muted-foreground">
              {isZh
                ? "每张卡统一为「多团队输入证据贴 → AI 候选共创贴 → 4 个标准化签认输出槽」，并实时投射至 Board 做空间拓扑决策诊断。"
                : "Every card unifies multi-team Input Stickies -> AI Candidate Co-Creation -> 4 Standardized Output Slots projected onto the Visual Decision Board."}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {STANDARD_IO_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.templateId}
                  data-testid={`tpl-preview-${tpl.templateId}`}
                  className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-card-foreground">
                      {isZh ? tpl.title.zh : tpl.title.en}
                    </span>
                    <Badge tone={tpl.aiPermitted ? "ai" : "danger"}>
                      {tpl.aiPermitted
                        ? isZh
                          ? "人机便利贴共创"
                          : "AI Co-Create"
                        : isZh
                          ? "零 AI 人工盲演"
                          : "Zero-AI Gate"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {isZh ? tpl.summary.zh : tpl.summary.en}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1 text-xs text-muted-foreground">
                    <span>
                      {isZh
                        ? `输入槽 ${tpl.inputSlots.length} · 标准输出槽 ${tpl.outputSlots.length}`
                        : `${tpl.inputSlots.length} Inputs · ${tpl.outputSlots.length} Outputs`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

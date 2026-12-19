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
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Layers,
  Play,
  Plus,
  Search,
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
import { DEMO_CONSULTING_PROJECT_ID } from "@/lib/consulting-demo-sandbox";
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
  const [searchQuery, setSearchQuery] = React.useState<string>("");

  const [engagementTitle, setEngagementTitle] = React.useState<string>(
    "云屿旅宿湖滨店 · 金卡延退 AI 转型试点",
  );
  const [clientName, setClientName] = React.useState<string>("云屿旅宿 · 湖滨店");
  const [sectorCode, setSectorCode] = React.useState<ConsultingSectorCode>("S01");
  const [scopePreset, setScopePreset] =
    React.useState<ConsultingScopePreset>("full_transformation");
  const [creating, setCreating] = React.useState<boolean>(false);
  const [createError, setCreateError] = React.useState<string | null>(null);

  const loadEngagementProjects = React.useCallback(
    async (targetOrgId: string) => {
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
            ? "读取组织咨询项目列表失败，请稍后重试或直接进入交互样板间演练。"
            : "Failed to load consulting engagements. Please retry or launch the interactive demo sandbox.",
        );
        setProjects([]);
      } finally {
        setLoading(false);
      }
    },
    [isZh],
  );

  React.useEffect(() => {
    void loadEngagementProjects(orgId);
  }, [orgId, loadEngagementProjects]);

  const selectedSector =
    CONSULTING_SECTOR_CATALOG.find((s) => s.code === sectorCode) ??
    CONSULTING_SECTOR_CATALOG[0]!;

  const filteredProjects = React.useMemo(() => {
    if (!projects) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((item) => item.name.toLowerCase().includes(q));
  }, [projects, searchQuery]);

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
      <header className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-primary">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-card-foreground">
                {isZh
                  ? "AI 原生转型咨询工作台（Consulting Hub）"
                  : "AI-Native Transformation Consulting Hub"}
              </h1>
              <p className="text-sm text-muted-foreground">
                {isZh
                  ? "以 6 张简化标准化 I/O 便利贴卡串联一线事实、非 AI 低成本对照、跨团队签认与三透镜空间决策 Board。"
                  : "6 standardized I/O sticky templates connecting frontline evidence, non-AI baselines, cross-team sign-off, and a 3-lens Visual Decision Board."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">
              {isZh
                ? `${CONSULTING_SECTOR_CATALOG.length} 行业方法包 (S00–S10)`
                : `${CONSULTING_SECTOR_CATALOG.length} Sector Packs (S00–S10)`}
            </Badge>
            <Badge tone="ai">
              {isZh ? "6 张标准 I/O 模板" : "6 Standard I/O Cards"}
            </Badge>
            <Badge tone="outline">
              {isZh ? "三透镜决策 Board" : "3-Lens Visual Board"}
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted p-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-semibold text-card-foreground">
              {isZh
                ? "免配置交互样板间：云屿旅宿湖滨店 H17（S01 金卡延退 AI 原生转型全流程沙盒）"
                : "Zero-Setup Interactive Demo: Cloud Isle Hotel H17 (S01 Gold Late-Checkout Full Sandbox)"}
            </span>
            <span className="text-xs text-muted-foreground">
              {isZh
                ? "内置多团队角色切换、一线冲突原话贴、阻断异议压制高票、非 AI 基线对照与 TPL-06 零 AI 盲演门禁。"
                : "Pre-seeded with multi-team persona switching, frontline facts, blocking objections overriding votes, and TPL-06 zero-AI gate."}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            data-testid="open-interactive-demo-btn"
            onClick={() =>
              router.push(`/consulting/${DEMO_CONSULTING_PROJECT_ID}`)
            }
            className="h-8 shrink-0 gap-1.5 text-xs"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isZh ? "进入交互样板间演练" : "Launch Interactive Demo"}
            </span>
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="flex flex-col gap-4 border-border bg-card p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-card-foreground">
              {isZh ? "新建 AI 原生转型咨询项目" : "Start New Consulting Engagement"}
            </h2>
            <Badge tone="primary">{selectedSector.code}</Badge>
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
                placeholder={
                  isZh
                    ? "例如：某连锁酒店延迟退房人机协同试点"
                    : "Engagement title"
                }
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
                placeholder={
                  isZh ? "例如：云屿旅宿 · 湖滨店" : "Client organization"
                }
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label>
                {isZh
                  ? "选择行业方法包（第一性原理切口 vs 伪 AI 陷阱）"
                  : "Select Sector Pack (First-Principles Wedge vs AI-Theater Trap)"}
              </Label>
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
                      aria-pressed={active}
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

              <div
                data-testid="sector-first-principles-card"
                className="flex flex-col gap-2.5 rounded-lg border border-border bg-muted p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border pb-2">
                  <span className="font-semibold text-card-foreground">
                    {selectedSector.code} ·{" "}
                    {isZh ? selectedSector.name.zh : selectedSector.name.en}
                  </span>
                  <span className="text-muted-foreground">
                    {isZh
                      ? selectedSector.scenario.zh
                      : selectedSector.scenario.en}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div
                    data-testid="sector-ai-native-wedge"
                    className="flex flex-col gap-1 rounded-md border border-border bg-card p-2.5"
                  >
                    <div className="flex items-center gap-1 font-semibold text-card-foreground">
                      <CheckCircle2
                        className="h-3.5 w-3.5 text-success"
                        aria-hidden="true"
                      />
                      <span>
                        {isZh ? "AI 原生高杠杆切口" : "AI-Native Wedge"}
                      </span>
                    </div>
                    <p className="text-muted-foreground">
                      {isZh
                        ? selectedSector.aiNativeWedge.zh
                        : selectedSector.aiNativeWedge.en}
                    </p>
                  </div>

                  <div
                    data-testid="sector-ai-theater-trap"
                    className="flex flex-col gap-1 rounded-md border border-border bg-card p-2.5"
                  >
                    <div className="flex items-center gap-1 font-semibold text-card-foreground">
                      <AlertTriangle
                        className="h-3.5 w-3.5 text-warning"
                        aria-hidden="true"
                      />
                      <span>
                        {isZh ? "典型伪 AI 剧场陷阱" : "AI-Theater Trap"}
                      </span>
                    </div>
                    <p className="text-muted-foreground">
                      {isZh
                        ? selectedSector.aiTheaterTrap.zh
                        : selectedSector.aiTheaterTrap.en}
                    </p>
                  </div>
                </div>

                <div
                  data-testid="sector-non-ai-check"
                  className="rounded-md border border-border bg-background p-2 text-muted-foreground"
                >
                  <span className="font-semibold text-card-foreground">
                    {isZh
                      ? "先做零成本非 AI 简化："
                      : "Zero-Cost Non-AI Baseline First: "}
                  </span>
                  <span>
                    {isZh
                      ? selectedSector.nonAiFirstCheck.zh
                      : selectedSector.nonAiFirstCheck.en}
                  </span>
                </div>

                <div
                  data-testid="sector-hard-prohibitions"
                  className="flex items-start gap-1.5 text-destructive"
                >
                  <ShieldAlert
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    <strong>
                      {isZh ? "行业 AI 硬禁令：" : "Hard Guardrail: "}
                    </strong>
                    {isZh
                      ? selectedSector.hardProhibitions.zh
                      : selectedSector.hardProhibitions.en}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>
                {isZh ? "委托范围预设" : "Engagement Scope Preset"}
              </Label>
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
                        aria-pressed={active}
                        variant={active ? "secondary" : "outline"}
                        onClick={() => setScopePreset(preset)}
                        className="justify-between text-xs"
                      >
                        <span className="truncate">
                          {isZh ? meta.zh : meta.en}
                        </span>
                        <span className="ml-1 text-muted-foreground">
                          {meta.badge}
                        </span>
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
                  {isZh
                    ? "已有项目 · 进入咨询 I/O 决策工作台"
                    : "Active Projects · Open Consulting Board"}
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

            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="consulting-project-search-input"
                aria-label={
                  isZh ? "搜索咨询项目名称" : "Search consulting engagements"
                }
                data-testid="consulting-project-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isZh
                    ? "按项目或客户名称筛选..."
                    : "Filter engagements by title or client..."
                }
                className="h-9 pl-8 text-xs"
              />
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
              <div
                data-testid="loading"
                className="flex flex-col gap-3 animate-pulse"
              >
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="h-14 rounded-lg bg-muted" />
                ))}
              </div>
            ) : !projects || projects.length === 0 ? (
              <div
                data-testid="empty"
                className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-10 text-center"
              >
                <StickyNote
                  className="h-6 w-6 text-muted-foreground"
                  aria-hidden="true"
                />
                <p className="text-sm text-muted-foreground">
                  {isZh
                    ? "当前组织暂无进行中的项目，可在左侧创建项目或上方一键进入交互样板间。"
                    : "No active engagements yet. Create one on the left or launch the interactive demo sandbox above."}
                </p>
              </div>
            ) : filteredProjects.length === 0 ? (
              <div
                data-testid="empty"
                className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-8 text-center"
              >
                <p className="text-xs text-muted-foreground">
                  {isZh
                    ? `未找到匹配「${searchQuery}」的咨询项目。`
                    : `No consulting engagements matched "${searchQuery}".`}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSearchQuery("")}
                  className="h-7 text-xs"
                >
                  {isZh ? "清空筛选" : "Clear Filter"}
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {filteredProjects.slice(0, 8).map((proj) => (
                  <Link
                    key={proj.id}
                    href={`/consulting/${encodeURIComponent(proj.id)}`}
                    data-testid={`consulting-project-link-${proj.id}`}
                    className="group flex items-center justify-between rounded-lg border border-border bg-background p-3.5 transition-colors hover:border-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate text-sm font-medium text-card-foreground">
                        {proj.name}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {isZh
                          ? "打开标准化 I/O 便利贴 & Board"
                          : "Open I/O Stickies & Board"}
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
                  <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                    <span>
                      {isZh
                        ? `输入槽 ${tpl.inputSlots.length} 个`
                        : `${tpl.inputSlots.length} Input Slots`}
                    </span>
                    <span>
                      {isZh
                        ? `标准输出槽 ${tpl.outputSlots.length} 个`
                        : `${tpl.outputSlots.length} Output Slots`}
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

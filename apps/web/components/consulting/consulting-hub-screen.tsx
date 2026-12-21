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
  ChevronDown,
  ChevronUp,
  Compass,
  Play,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOptionalSession } from "@/components/session/session-provider";
import {
  DEMO_CONSULTING_PROJECT_ID,
  DEMO_INDUSTRY_PROJECTS,
  createLocalCustomConsultingProject,
  listLocalCustomConsultingProjects,
} from "@/lib/consulting-demo-sandbox";
import { useI18n } from "@/lib/i18n/provider";
import { bootstrapConsultingWorkbench } from "@/lib/live-consulting-io-board";
import {
  createProject,
  listProjects,
  type ProjectListItem,
} from "@/lib/live-projects";
import { HUMAN_STAGE_META } from "./consulting-stage-meta";

const SCOPE_PRESET_LABELS: Record<
  ConsultingScopePreset,
  { readonly zh: string; readonly en: string; readonly descZh: string; readonly descEn: string }
> = {
  full_transformation: {
    zh: "完整六步转型",
    en: "Full 6-Step Journey",
    descZh: "从痛点立项到客户独立接管",
    descEn: "From charter to solo client takeover",
  },
  diagnostic_selection: {
    zh: "快速诊断与选题",
    en: "Diagnostic & Scope",
    descZh: "聚焦前 3 步理清痛点与最小试点",
    descEn: "Focus on steps 1-3 to pick the right pilot",
  },
  controlled_pilot: {
    zh: "小范围受控试点",
    en: "Controlled Pilot",
    descZh: "走到第 5 步完成验证与退回演练",
    descEn: "Validate pilot metrics and manual fallback",
  },
  client_handover: {
    zh: "试点移交客户",
    en: "Pilot + Handover",
    descZh: "包含客户班组无外援独立演练",
    descEn: "Include unassisted client team takeover",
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

  const [createOpen, setCreateOpen] = React.useState<boolean>(false);
  const [showAdvancedScope, setShowAdvancedScope] =
    React.useState<boolean>(false);
  const [engagementTitle, setEngagementTitle] = React.useState<string>(
    "云屿旅宿湖滨店 · 延迟退房协同试点",
  );
  const [clientName, setClientName] = React.useState<string>("云屿旅宿 · 湖滨店");
  const [userEditedTitle, setUserEditedTitle] = React.useState<boolean>(false);
  const [userEditedClient, setUserEditedClient] = React.useState<boolean>(false);
  const [sectorCode, setSectorCode] = React.useState<ConsultingSectorCode>("S01");

  const handleSelectSector = (nextCode: ConsultingSectorCode) => {
    setSectorCode(nextCode);
    const meta = CONSULTING_SECTOR_CATALOG.find((s) => s.code === nextCode);
    if (!meta) return;
    if (!userEditedTitle) {
      setEngagementTitle(
        isZh
          ? `${meta.name.zh} · AI 原生转型试点`
          : `${meta.name.en} · AI-Native Pilot`,
      );
    }
    if (!userEditedClient) {
      const shortSector = meta.name.zh.split("（")[0] ?? meta.name.zh;
      setClientName(isZh ? `${shortSector}试点业务团队` : `${meta.name.en} Team`);
    }
  };
  const [scopePreset, setScopePreset] =
    React.useState<ConsultingScopePreset>("full_transformation");
  const [creating, setCreating] = React.useState<boolean>(false);
  const [createError, setCreateError] = React.useState<string | null>(null);

  const isGuestSession =
    session?.session?.sessionToken === "guest-local-offline" ||
    orgId === "guest-local-org";

  const loadEngagementProjects = React.useCallback(
    async (targetOrgId: string) => {
      if (!targetOrgId || isGuestSession) {
        setLoadError(null);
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
            ? "暂时无法读取项目列表，您可以稍后重试或先体验下方的交互样板项目。"
            : "Unable to load projects right now. Retry shortly or explore the sample engagement below.",
        );
        setProjects([]);
      } finally {
        setLoading(false);
      }
    },
    [isZh, isGuestSession],
  );

  React.useEffect(() => {
    void loadEngagementProjects(orgId);
  }, [orgId, loadEngagementProjects]);

  const selectedSector =
    CONSULTING_SECTOR_CATALOG.find((s) => s.code === sectorCode) ??
    CONSULTING_SECTOR_CATALOG[0]!;

  const filteredProjects = React.useMemo(() => {
    const localItems = listLocalCustomConsultingProjects().map((item) => ({
      id: item.id,
      name: item.title,
      status: "active" as const,
      kind: "general" as const,
      createdAt: item.createdAt,
      updatedAt: item.createdAt,
    }));
    const merged = [...localItems, ...(projects ?? [])];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return merged;
    return merged.filter((item) => item.name.toLowerCase().includes(q));
  }, [projects, searchQuery]);

  const handleCreateEngagement = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creating) return;
    const trimmedTitle = engagementTitle.trim();
    if (!trimmedTitle) {
      setCreateError(
        isZh ? "请填写一个清晰的项目名称。" : "Please enter a project title.",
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
      setCreateOpen(false);
      router.push(`/consulting/${encodeURIComponent(created.id)}`);
    } catch {
      // Seamless local-first fallback when offline, in desktop local mode, or cloud API rejects
      const localCreated = createLocalCustomConsultingProject({
        title: trimmedTitle,
        clientName: clientName.trim() || "Enterprise Client",
        sectorCode,
        scopePreset,
      });
      setCreateOpen(false);
      router.push(`/consulting/${encodeURIComponent(localCreated.id)}`);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 md:px-8 md:py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <div className="inline-flex items-center gap-2 text-12 font-medium text-muted-foreground">
            <Compass className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>{isZh ? "AI 转型共创工作台" : "AI Transformation Studio"}</span>
          </div>
          <h1 className="text-24 font-bold tracking-tight text-card-foreground md:text-30">
            {isZh ? "咨询项目" : "Consulting Projects"}
          </h1>
          <p className="max-w-2xl text-14 text-muted-foreground">
            {isZh
              ? "用简单的便利贴串联一线事实、非 AI 对照做法与团队共识，循序走完从问题诊断到客户独立接管的六步旅程。"
              : "Connect frontline facts, simple non-AI baselines, and team consensus with sticky notes across a clear 6-step transformation journey."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            data-testid="open-interactive-demo-btn"
            onClick={() =>
              router.push(`/consulting/${DEMO_CONSULTING_PROJECT_ID}`)
            }
            className="h-10 gap-2 px-4 text-13"
          >
            <Play className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>{isZh ? "体验样板项目" : "Try Sample Project"}</span>
          </Button>

          <Button
            type="button"
            variant="primary"
            data-testid="open-create-engagement-btn"
            onClick={() => setCreateOpen(true)}
            className="h-10 gap-2 px-5 text-13"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{isZh ? "新建咨询项目" : "New Project"}</span>
          </Button>
        </div>
      </header>

      <Card className="flex flex-col gap-4 rounded-container border-border bg-card p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Badge tone="ai">{isZh ? "互动样板" : "Interactive Sample"}</Badge>
              <h2 className="text-16 font-semibold text-card-foreground">
                {isZh
                  ? "云屿旅宿湖滨店 · 金卡延迟退房人机协同"
                  : "Cloud Isle Hotel · Late-Checkout Transformation"}
              </h2>
            </div>
            <p className="text-13 text-muted-foreground">
              {isZh
                ? "无需配置数据，直接体验一线员工、业务主管与咨询顾问如何用便利贴和 AI 一起理清痛点、解决分歧并确认交付。"
                : "Explore how frontline staff, business leads, and consultants co-create with sticky notes and AI without any setup."}
            </p>
          </div>
          <Link
            href={`/consulting/${DEMO_CONSULTING_PROJECT_ID}`}
            className="inline-flex items-center gap-1.5 rounded-control px-3 py-2 text-13 font-medium text-primary transition-colors duration-base hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>{isZh ? "打开样板看板" : "Open Sample Board"}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <span className="text-12 font-medium text-muted-foreground">
            {isZh ? "快速体验 3 行业交互样板：" : "Try 3 Industry Samples:"}
          </span>
          {DEMO_INDUSTRY_PROJECTS.map((sample) => (
            <Link
              key={sample.id}
              href={`/consulting/${sample.id}`}
              data-testid={`open-sample-${sample.sectorCode.toLowerCase()}`}
              className="inline-flex items-center gap-1.5 rounded-pill border border-border bg-muted px-3 py-1 text-12 font-medium text-card-foreground transition-colors duration-base hover:border-primary hover:bg-card"
            >
              <span>{isZh ? sample.name.zh : sample.name.en}</span>
              <ArrowRight className="h-3 w-3 text-primary" aria-hidden="true" />
            </Link>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-border pt-4 sm:grid-cols-3 lg:grid-cols-6">
          {STANDARD_IO_TEMPLATES.map((tpl) => {
            const meta = HUMAN_STAGE_META[tpl.templateId];
            return (
              <div
                key={tpl.templateId}
                data-testid={`tpl-preview-${tpl.templateId}`}
                className="flex flex-col gap-1 rounded-card bg-muted p-3"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-11 font-medium text-muted-foreground">
                    {isZh ? `第 ${meta.stepNumber} 步` : `Step ${meta.stepNumber}`}
                  </span>
                  {!tpl.aiPermitted && (
                    <Badge tone="neutral">
                      {isZh ? "纯人工接管" : "Client Solo"}
                    </Badge>
                  )}
                </div>
                <span className="text-13 font-semibold text-card-foreground">
                  {isZh ? meta.shortName.zh : meta.shortName.en.replace(/^\d+\.\s*/, "")}
                </span>
              </div>
            );
          })}
        </div>
      </Card>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-18 font-semibold text-card-foreground">
              {isZh ? "我的项目" : "Active Projects"}
            </h2>
            {projects && projects.length > 0 && (
              <Badge tone="neutral">{projects.length}</Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="consulting-project-search-input"
                aria-label={isZh ? "搜索咨询项目" : "Search consulting projects"}
                data-testid="consulting-project-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isZh ? "搜索项目名称..." : "Search projects..."}
                className="h-9 w-56 pl-9 text-13 md:w-64"
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void loadEngagementProjects(orgId)}
              disabled={loading}
              className="h-9 text-12 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
            >
              {isZh ? "刷新" : "Refresh"}
            </Button>
          </div>
        </div>

        {loadError && (
          <p
            role="alert"
            data-testid="err-consulting-hub"
            className="rounded-card border border-destructive bg-card px-4 py-3 text-13 text-destructive"
          >
            {loadError}
          </p>
        )}

        {loading ? (
          <div
            data-testid="loading"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 animate-pulse"
          >
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-28 rounded-container bg-muted" />
            ))}
          </div>
        ) : !projects || projects.length === 0 ? (
          <div
            data-testid="empty"
            className="flex flex-col items-center gap-4 rounded-container border border-dashed border-border bg-card py-16 text-center"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-primary">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-16 font-semibold text-card-foreground">
                {isZh ? "还没有咨询项目" : "No consulting projects yet"}
              </p>
              <p className="max-w-md text-13 text-muted-foreground">
                {isZh
                  ? "创建一个新项目开始团队便利贴共创，或者先打开上方样板项目熟悉流程。"
                  : "Start your first project for sticky-note co-creation, or explore the sample engagement above."}
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setCreateOpen(true)}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{isZh ? "新建第一个项目" : "Create First Project"}</span>
            </Button>
          </div>
        ) : filteredProjects.length === 0 ? (
          <div
            data-testid="empty"
            className="flex flex-col items-center gap-3 rounded-container border border-dashed border-border bg-card py-12 text-center"
          >
            <p className="text-13 text-muted-foreground">
              {isZh
                ? `没有找到包含「${searchQuery}」的项目。`
                : `No projects matched "${searchQuery}".`}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSearchQuery("")}
            >
              {isZh ? "清除搜索条件" : "Clear Search"}
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProjects.slice(0, 12).map((proj) => (
              <Link
                key={proj.id}
                href={`/consulting/${encodeURIComponent(proj.id)}`}
                data-testid={`consulting-project-link-${proj.id}`}
                className="group flex flex-col justify-between gap-4 rounded-container border border-border bg-card p-5 shadow-sm transition-all duration-base hover:border-primary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex flex-col gap-1.5">
                  <p className="line-clamp-2 text-16 font-semibold text-card-foreground">
                    {proj.name}
                  </p>
                  <p className="text-12 text-muted-foreground">
                    {isZh
                      ? "六步便利贴共创看板"
                      : "6-Step Sticky-Note Decision Board"}
                  </p>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-3 text-12 font-medium text-primary">
                  <span>{isZh ? "进入项目工作台" : "Open Workspace"}</span>
                  <ArrowRight
                    className="h-4 w-4 transition-transform duration-base group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          closeTestId="close-create-consulting-dialog"
          className="max-w-2xl"
        >
          <DialogHeader>
            <DialogTitle>
              {isZh ? "新建 AI 转型咨询项目" : "New Consulting Project"}
            </DialogTitle>
            <DialogDescription>
              {isZh
                ? "填写项目名称并选择所在行业，系统会自动为你准备好六步引导看板与启动便利贴。"
                : "Name your project and pick an industry to pre-populate a guided 6-step board."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateEngagement} className="flex flex-col gap-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="consulting-engagement-title">
                  {isZh ? "项目名称" : "Project Name"}
                </Label>
                <Input
                  id="consulting-engagement-title"
                  data-testid="consulting-title-input"
                  value={engagementTitle}
                  onChange={(e) => {
                    setEngagementTitle(e.target.value);
                    setUserEditedTitle(true);
                  }}
                  placeholder={
                    isZh
                      ? "例如：门店自提库存核对协同试点"
                      : "e.g. Store Pickup Verification Pilot"
                  }
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="consulting-client-name">
                  {isZh ? "客户或业务团队" : "Client / Business Unit"}
                </Label>
                <Input
                  id="consulting-client-name"
                  data-testid="consulting-client-input"
                  value={clientName}
                  onChange={(e) => {
                    setClientName(e.target.value);
                    setUserEditedClient(true);
                  }}
                  placeholder={
                    isZh ? "例如：云屿旅宿 · 湖滨店" : "e.g. Cloud Isle Hotel"
                  }
                />
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <Label>
                {isZh
                  ? `所属行业场景（共 ${CONSULTING_SECTOR_CATALOG.length} 类）`
                  : `Industry Scenario (${CONSULTING_SECTOR_CATALOG.length} Packs)`}
              </Label>
              <div
                role="group"
                aria-label={isZh ? "行业场景选择" : "Industry selector"}
                className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1"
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
                      onClick={() => handleSelectSector(sector.code)}
                      className="h-8 rounded-pill px-3 text-12"
                    >
                      {isZh ? sector.name.zh : sector.name.en}
                    </Button>
                  );
                })}
              </div>

              <div
                data-testid="sector-first-principles-card"
                className="flex flex-col gap-3 rounded-card border border-border bg-muted p-4 text-12"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="font-semibold text-card-foreground">
                    {isZh ? selectedSector.name.zh : selectedSector.name.en}
                  </span>
                  <span className="text-muted-foreground">
                    {isZh
                      ? selectedSector.scenario.zh
                      : selectedSector.scenario.en}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div
                    data-testid="sector-ai-native-wedge"
                    className="flex flex-col gap-1 rounded-control bg-card p-3"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-card-foreground">
                      <CheckCircle2
                        className="h-3.5 w-3.5 text-success"
                        aria-hidden="true"
                      />
                      <span>{isZh ? "推荐切入点" : "Recommended Wedge"}</span>
                    </div>
                    <p className="text-muted-foreground">
                      {isZh
                        ? selectedSector.aiNativeWedge.zh
                        : selectedSector.aiNativeWedge.en}
                    </p>
                  </div>

                  <div
                    data-testid="sector-ai-theater-trap"
                    className="flex flex-col gap-1 rounded-control bg-card p-3"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-card-foreground">
                      <AlertTriangle
                        className="h-3.5 w-3.5 text-warning"
                        aria-hidden="true"
                      />
                      <span>{isZh ? "常见踩坑提醒" : "Common Pitfall"}</span>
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
                  className="text-muted-foreground"
                >
                  <strong className="text-card-foreground">
                    {isZh ? "先试简单非 AI 做法：" : "Try Non-AI Baseline First: "}
                  </strong>
                  {isZh
                    ? selectedSector.nonAiFirstCheck.zh
                    : selectedSector.nonAiFirstCheck.en}
                </div>

                <div
                  data-testid="sector-hard-prohibitions"
                  className="flex items-center gap-1.5 text-destructive"
                >
                  <ShieldAlert
                    className="h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {isZh
                      ? selectedSector.hardProhibitions.zh
                      : selectedSector.hardProhibitions.en}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowAdvancedScope((v) => !v)}
                className="h-7 self-start px-2 text-12 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
              >
                {showAdvancedScope ? (
                  <ChevronUp className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                )}
                {isZh
                  ? `项目阶段范围：${SCOPE_PRESET_LABELS[scopePreset].zh}`
                  : `Journey Scope: ${SCOPE_PRESET_LABELS[scopePreset].en}`}
              </Button>

              {showAdvancedScope && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(
                    Object.keys(SCOPE_PRESET_LABELS) as ConsultingScopePreset[]
                  ).map((preset) => {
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
                        className="h-auto flex-col items-start gap-0.5 p-2.5 text-left"
                      >
                        <span className="text-12 font-semibold">
                          {isZh ? meta.zh : meta.en}
                        </span>
                        <span className="text-11 text-muted-foreground">
                          {isZh ? meta.descZh : meta.descEn}
                        </span>
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>

            {createError && (
              <p
                role="alert"
                data-testid="err-consulting-create"
                className="text-12 text-destructive"
              >
                {createError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                {isZh ? "取消" : "Cancel"}
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={creating}
                data-testid="consulting-create-submit"
              >
                {creating
                  ? isZh
                    ? "正在准备看板..."
                    : "Preparing Board..."
                  : isZh
                    ? "创建并进入看板"
                    : "Create & Open Board"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

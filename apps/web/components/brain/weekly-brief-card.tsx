"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  Lock,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { BriefCitationRef } from "@repo/contracts/chat-knowledge-graph";
import { ClaimSourceDrawer } from "@/components/chat/knowledge/claim-source-drawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import {
  fetchClaimSources,
  fetchPersonalProjectBrief,
  fetchPersonalProjectScope,
  updatePersonalProjectScope,
  type ClaimSources,
  type PersonalProjectBriefOutput,
  type PersonalProjectScopeData,
} from "@/lib/knowledge-graph-api";
import { listProjects } from "@/lib/live-projects";
import { cn } from "@/lib/utils";

function defaultBriefWindow(): { windowStartAt: string; windowEndAt: string } {
  const now = new Date();
  const start = new Date(now.getTime() - 2 * 24 * 3600_000);
  const end = new Date(now.getTime() + 7 * 24 * 3600_000);
  return {
    windowStartAt: start.toISOString(),
    windowEndAt: end.toISOString(),
  };
}

function formatInferenceLabel(
  info: PersonalProjectBriefOutput["inferenceLocation"],
  isZh: boolean,
): string {
  if (info.degradedReason === "LOCAL_MODEL_UNAVAILABLE") {
    return isZh
      ? "本机确定性核查（本地模型未就绪，零云端回退）"
      : "On-device deterministic check (local model unavailable, zero cloud fallback)";
  }
  const modeLabel =
    info.mode === "local"
      ? isZh
        ? "本机推理"
        : "On-device"
      : info.mode === "self_hosted"
        ? isZh
          ? "自托管推理"
          : "Self-hosted"
        : isZh
          ? "云端推理"
          : "Cloud";
  return info.modelId ? `${modeLabel} · ${info.modelId}` : modeLabel;
}

export function WeeklyBriefCard({ orgId }: { orgId: string }): JSX.Element {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";

  const [scopeState, setScopeState] = React.useState<
    | { readonly status: "loading" }
    | { readonly status: "error"; readonly message: string }
    | { readonly status: "ready"; readonly data: PersonalProjectScopeData }
  >({ status: "loading" });

  const [selectedIds, setSelectedIds] = React.useState<readonly string[]>([]);
  const [audienceMode, setAudienceMode] = React.useState<"personal_brief" | "project_preview">(
    "personal_brief",
  );
  const [previewTargetId, setPreviewTargetId] = React.useState<string>("");
  const [collapsed, setCollapsed] = React.useState(false);
  const [completedOpen, setCompletedOpen] = React.useState(true);
  const [copied, setCopied] = React.useState(false);

  const [briefState, setBriefState] = React.useState<
    | { readonly status: "idle" | "loading" }
    | { readonly status: "error"; readonly message: string }
    | { readonly status: "ready"; readonly data: PersonalProjectBriefOutput }
  >({ status: "loading" });

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [drawerLoading, setDrawerLoading] = React.useState(false);
  const [drawerError, setDrawerError] = React.useState<string | null>(null);
  const [drawerData, setDrawerData] = React.useState<ClaimSources | null>(null);
  const [refreshNonce, setRefreshNonce] = React.useState(0);

  // I-PB-1 / I-PB-9：切换组织时立即清空一切跨项目简报、单项目预览与来源抽屉缓存
  React.useEffect(() => {
    setScopeState({ status: "loading" });
    setSelectedIds([]);
    setAudienceMode("personal_brief");
    setPreviewTargetId("");
    setBriefState({ status: "loading" });
    setDrawerOpen(false);
    setDrawerData(null);
    setDrawerError(null);
    setCopied(false);
  }, [orgId]);

  React.useEffect(() => {
    if (!orgId) {
      setScopeState({
        status: "ready",
        data: {
          projects: [],
          selectedProjectIds: [],
          eligibleProjectIds: [],
          excludedByAiSourceProjectIds: [],
          updatedAt: null,
        },
      });
      setBriefState({ status: "idle" });
      return;
    }

    const ac = new AbortController();
    let active = true;
    setScopeState({ status: "loading" });

    void (async () => {
      try {
        const scope = await fetchPersonalProjectScope(ac.signal);
        if (!active) return;
        setScopeState({ status: "ready", data: scope });
        setSelectedIds(scope.selectedProjectIds);
        const firstTarget = scope.selectedProjectIds[0] ?? scope.projects[0]?.projectId ?? "";
        setPreviewTargetId((prev) =>
          scope.projects.some((p) => p.projectId === prev) ? prev : firstTarget,
        );
      } catch {
        try {
          const fallbackList = await listProjects(orgId);
          if (!active) return;
          const activeItems = fallbackList.filter((p) => p.status === "active");
          const fallbackIds = activeItems.map((p) => p.id);
          const fallbackScope: PersonalProjectScopeData = {
            projects: activeItems.map((p) => ({
              projectId: p.id,
              name: p.name,
              kind: p.kind,
              status: p.status,
              selected: true,
              needsAuthorizationConfirm: false,
              chatAiSourceEnabled: true,
              eligibleForRetrieval: true,
            })),
            selectedProjectIds: fallbackIds,
            eligibleProjectIds: fallbackIds,
            excludedByAiSourceProjectIds: [],
            updatedAt: null,
          };
          setScopeState({ status: "ready", data: fallbackScope });
          setSelectedIds(fallbackIds);
          setPreviewTargetId((prev) => prev || fallbackIds[0] || "");
        } catch {
          if (!active) return;
          setScopeState({
            status: "error",
            message: isZh
              ? "暂时读不到你的授权项目范围，请稍后重试。"
              : "Could not load your authorized project scope.",
          });
          setBriefState({ status: "idle" });
        }
      }
    })();

    return () => {
      active = false;
      ac.abort();
    };
  }, [orgId, isZh, refreshNonce]);

  React.useEffect(() => {
    if (scopeState.status !== "ready") return;
    if (audienceMode === "personal_brief" && selectedIds.length === 0) {
      setBriefState({ status: "idle" });
      return;
    }
    const target =
      audienceMode === "project_preview"
        ? previewTargetId || selectedIds[0] || scopeState.data.projects[0]?.projectId || ""
        : null;
    if (audienceMode === "project_preview" && !target) {
      setBriefState({ status: "idle" });
      return;
    }

    const ac = new AbortController();
    let active = true;
    setBriefState({ status: "loading" });
    const win = defaultBriefWindow();

    void fetchPersonalProjectBrief(
      {
        purpose: audienceMode,
        selectedProjectIds: audienceMode === "project_preview" && target ? [target] : [...selectedIds],
        targetProjectId: audienceMode === "project_preview" ? target : null,
        windowStartAt: win.windowStartAt,
        windowEndAt: win.windowEndAt,
        timezone: "Asia/Shanghai",
      },
      ac.signal,
    ).then(
      (brief) => {
        if (!active) return;
        setBriefState({ status: "ready", data: brief });
      },
      () => {
        if (!active) return;
        setBriefState({
          status: "error",
          message: isZh
            ? "生成周会准备卡失败，请检查本地知识服务或重试。"
            : "Failed to build weekly preparation brief.",
        });
      },
    );

    return () => {
      active = false;
      ac.abort();
    };
  }, [scopeState, selectedIds, audienceMode, previewTargetId, isZh]);

  const persistScopeSelection = (
    mode: "explicit" | "select_all_current_readable",
    nextIds: readonly string[],
  ) => {
    setSelectedIds(nextIds);
    void updatePersonalProjectScope({
      mode,
      ...(mode === "explicit" ? { selectedProjectIds: [...nextIds] } : {}),
    })
      .then((updated) => {
        setScopeState({ status: "ready", data: updated });
      })
      .catch(() => undefined);
  };

  const toggleProject = (projectId: string) => {
    const next = selectedIds.includes(projectId)
      ? selectedIds.filter((id) => id !== projectId)
      : [...selectedIds, projectId];
    persistScopeSelection("explicit", next);
  };

  const openCitationSource = (cit: BriefCitationRef) => {
    if (cit.kind !== "claim") return;
    setDrawerOpen(true);
    setDrawerLoading(true);
    setDrawerError(null);
    setDrawerData(null);
    void fetchClaimSources(cit.id).then(
      (sources) => {
        setDrawerData(sources);
        setDrawerLoading(false);
      },
      () => {
        setDrawerError(
          isZh ? "无法读取该条引用的原始证据或来源已撤回。" : "Could not load claim source.",
        );
        setDrawerLoading(false);
      },
    );
  };

  const handleCopyPreview = () => {
    if (briefState.status !== "ready" || !briefState.data.previewDraftText) return;
    void globalThis.navigator?.clipboard?.writeText(briefState.data.previewDraftText);
    setCopied(true);
  };

  if (scopeState.status === "loading") {
    return (
      <div data-testid="loading" className="flex flex-col gap-3 animate-pulse">
        <div className="h-14 rounded-card bg-muted" />
        <div className="h-24 rounded-card bg-muted" />
        <div className="h-28 rounded-card bg-muted" />
      </div>
    );
  }

  if (scopeState.status === "error") {
    return (
      <div
        role="alert"
        data-testid="err-brief"
        className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-card p-4 text-12 text-destructive"
      >
        <span>{scopeState.message}</span>
        <Button size="sm" variant="outline" onClick={() => setRefreshNonce((n) => n + 1)}>
          {isZh ? "重试" : "Retry"}
        </Button>
      </div>
    );
  }

  const projects = scopeState.data.projects;
  if (projects.length === 0) {
    return (
      <div
        data-testid="empty"
        className="flex flex-col items-center gap-3 rounded-card border border-dashed border-border bg-card p-8 text-center"
      >
        <p className="text-13 text-muted-foreground">
          {isZh
            ? "当前组织下暂无本人可读的项目。加入或创建项目后即可在此对照跨项目承诺与准备周会。"
            : "No readable projects in this organization yet."}
        </p>
        <Button asChild size="sm" variant="outline">
          <Link href="/projects">{isZh ? "前往项目列表" : "Open Projects"}</Link>
        </Button>
      </div>
    );
  }

  const brief = briefState.status === "ready" ? briefState.data : null;
  const citationByCode = new Map(
    (brief?.citations ?? []).map((c) => [c.refCode, c] as const),
  );
  const activePreviewProject = projects.find(
    (p) => p.projectId === (previewTargetId || projects[0]?.projectId),
  );
  const memoryPaused =
    brief?.excludedScopes.some((s) => s.reason === "MEMORY_PAUSED") ?? false;
  const degradedChannelLabels: string[] = [];
  if (brief?.degradedChannels.includes("vector")) {
    degradedChannelLabels.push(isZh ? "向量检索未就绪" : "vector unavailable");
  }
  if (brief?.degradedChannels.includes("graph")) {
    degradedChannelLabels.push(isZh ? "图检索不可用" : "graph unavailable");
  }

  return (
    <section
      aria-label={isZh ? "跨项目周会准备卡" : "Weekly Meeting Preparation Card"}
      data-testid="weekly-brief-card"
      className="flex flex-col gap-4 rounded-card border border-border bg-card p-4 text-card-foreground shadow-sm sm:p-5"
    >
      {/* 1. 范围选择栏与本机推理元数据 */}
      <div className="flex flex-col gap-3" data-testid="brief-scope-selector">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarClock aria-hidden="true" className="h-4 w-4 text-brand-ink" />
            <h2 className="text-16 font-semibold tracking-tight">
              {isZh ? "周会准备卡" : "Weekly Preparation Brief"}
            </h2>
            {brief ? (
              <Badge tone="ai" data-testid="brief-inference-location">
                {formatInferenceLabel(brief.inferenceLocation, isZh)}
              </Badge>
            ) : null}
            {memoryPaused ? (
              <Badge tone="attention" data-testid="brief-memory-paused-badge">
                {isZh ? "个人记忆已暂停" : "Memory paused"}
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {brief ? (
              <span className="text-11 text-muted-foreground" data-testid="brief-data-as-of">
                {isZh ? "数据截至 " : "As of "}
                {brief.dataAsOf.slice(0, 16).replace("T", " ")}
              </span>
            ) : null}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setRefreshNonce((n) => n + 1)}
              data-testid="brief-refresh-btn"
            >
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{isZh ? "重算" : "Refresh"}</span>
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-expanded={!collapsed}
              data-testid="brief-collapse-toggle"
            >
              {collapsed ? (
                <>
                  <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{isZh ? "展开卡片" : "Expand"}</span>
                </>
              ) : (
                <>
                  <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{isZh ? "收起" : "Collapse"}</span>
                </>
              )}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {projects.map((p) => {
            const checked = selectedIds.includes(p.projectId);
            return (
              <Button
                key={p.projectId}
                size="xs"
                variant={checked ? "primary" : "outline"}
                aria-pressed={checked}
                disabled={audienceMode === "project_preview"}
                onClick={() => toggleProject(p.projectId)}
                data-testid={`brief-scope-item-${p.projectId}`}
              >
                <span>{p.name}</span>
                {p.needsAuthorizationConfirm ? (
                  <Badge tone="attention" data-testid="brief-reauth-badge">
                    {isZh ? "需确认纳入" : "Confirm to include"}
                  </Badge>
                ) : null}
              </Button>
            );
          })}
          {audienceMode === "personal_brief" ? (
            <>
              <Button
                size="xs"
                variant="secondary"
                onClick={() =>
                  persistScopeSelection(
                    "select_all_current_readable",
                    projects.map((p) => p.projectId),
                  )
                }
                data-testid="brief-select-all-btn"
              >
                {isZh ? "全选当前可读项目" : "Select all readable"}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => persistScopeSelection("explicit", [])}
                data-testid="brief-clear-all-btn"
              >
                {isZh ? "一键排除" : "Clear all"}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* 2. 检索通道与遗漏状态条（GAP-PB04-05：收起态亦常驻可见） */}
      <div
        data-testid="brief-channel-status"
        className="flex flex-wrap items-center gap-2 rounded-control border border-border-subtle bg-muted px-3 py-2 text-11 text-muted-foreground"
      >
        <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-brand-ink" />
        {degradedChannelLabels.length > 0 ? (
          <span>
            {isZh
              ? `当前仅文字检索（${degradedChannelLabels.join(" · ")}）`
              : `Text retrieval only (${degradedChannelLabels.join(" · ")})`}
          </span>
        ) : (
          <span>
            {isZh
              ? "检索通道正常（仅读取当前组织已授权纳入范围）"
              : "Retrieval channels healthy (scoped to authorized projects)"}
          </span>
        )}
        {brief && brief.unprocessedProjectIds.length > 0 ? (
          <Badge tone="attention">
            {isZh
              ? `未处理范围：还有 ${String(brief.unprocessedProjectIds.length)} 个已选项目未纳入本次比较`
              : `${String(brief.unprocessedProjectIds.length)} selected project(s) omitted by budget`}
          </Badge>
        ) : null}
        {brief && brief.excludedScopes.length > 0 ? (
          <span>
            {isZh ? "已排除：" : "Excluded: "}
            {brief.excludedScopes
              .map((s) =>
                s.reason === "MEMORY_PAUSED"
                  ? `${s.scopeLabel}（${isZh ? "记忆已暂停" : "paused"}）`
                  : s.reason === "AI_SOURCE_DISABLED"
                    ? `${s.scopeLabel}（${isZh ? "AI 来源已关闭" : "AI disabled"}）`
                    : `${s.scopeLabel}（${isZh ? "已归档" : "archived"}）`,
              )
              .join("、")}
          </span>
        ) : null}
      </div>

      {/* 3. 正文（支持折叠） */}
      {!collapsed ? (
        <div className="flex flex-col gap-4">
          {/* 阅读范围切换器 */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3"
            data-testid="brief-audience-switch"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant={audienceMode === "personal_brief" ? "primary" : "outline"}
                onClick={() => {
                  setAudienceMode("personal_brief");
                  setCopied(false);
                }}
                data-testid="brief-mode-personal"
              >
                <Lock aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{isZh ? "仅本人跨项目分析" : "Personal Cross-Project Brief"}</span>
              </Button>
              <Button
                size="sm"
                variant={audienceMode === "project_preview" ? "primary" : "outline"}
                onClick={() => {
                  const first = previewTargetId || selectedIds[0] || projects[0]?.projectId || "";
                  setPreviewTargetId(first);
                  setAudienceMode("project_preview");
                  setCopied(false);
                }}
                data-testid="brief-mode-project-preview"
              >
                <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                <span>
                  {activePreviewProject
                    ? isZh
                      ? `${activePreviewProject.name} 可分享预览`
                      : `${activePreviewProject.name} Shareable Preview`
                    : isZh
                      ? "单项目可分享预览"
                      : "Single-Project Preview"}
                </span>
              </Button>
            </div>

            {audienceMode === "project_preview" && projects.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1.5" data-testid="brief-preview-target-select">
                {projects.map((p) => (
                  <Button
                    key={p.projectId}
                    size="xs"
                    variant={p.projectId === activePreviewProject?.projectId ? "secondary" : "ghost"}
                    onClick={() => {
                      setPreviewTargetId(p.projectId);
                      setCopied(false);
                    }}
                    data-testid={`brief-preview-target-${p.projectId}`}
                  >
                    {p.name}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>

          {briefState.status === "loading" ? (
            <div data-testid="loading" className="flex flex-col gap-2.5 animate-pulse">
              <div className="h-16 rounded-control bg-muted" />
              <div className="h-16 rounded-control bg-muted" />
            </div>
          ) : null}

          {briefState.status === "error" ? (
            <p role="alert" data-testid="err-brief" className="text-12 text-destructive">
              {briefState.message}
            </p>
          ) : null}

          {briefState.status === "idle" ? (
            <div
              data-testid="empty"
              className="rounded-control border border-dashed border-border p-5 text-center text-12 text-muted-foreground"
            >
              {isZh
                ? "请至少勾选一个已授权项目以生成本周冲突核查与准备行动。"
                : "Select at least one authorized project to generate your weekly brief."}
            </div>
          ) : null}

          {brief ? (
            <>
              {/* 单项目可分享预览横幅与纯文本草稿 */}
              {audienceMode === "project_preview" ? (
                <div className="flex flex-col gap-3 rounded-control border border-border bg-brand-surface p-3.5 text-brand-surface-foreground">
                  <div
                    className="flex flex-wrap items-center justify-between gap-2"
                    data-testid="brief-preview-lock-banner"
                  >
                    <span className="text-12 font-medium">
                      {isZh
                        ? `仅使用「${activePreviewProject?.name ?? ""}」项目成员共同可见资料生成 · 预览不会自动发送`
                        : `Generated solely from materials shared with "${activePreviewProject?.name ?? ""}" members · Preview is never sent automatically`}
                    </span>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={handleCopyPreview}
                      data-testid="brief-copy-preview-btn"
                    >
                      <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>
                        {copied
                          ? isZh
                            ? "已复制预览"
                            : "Copied"
                          : isZh
                            ? "复制纯文本预览"
                            : "Copy plain-text preview"}
                      </span>
                    </Button>
                  </div>
                  <p className="text-13 leading-relaxed" data-testid="brief-preview-draft">
                    {brief.previewDraftText}
                  </p>
                </div>
              ) : null}

              {/* 置顶优先行动区（最多 3 项，绝不含已完成任务） */}
              <div className="flex flex-col gap-2.5" data-testid="brief-top-actions">
                <h3 className="text-12 font-semibold text-muted-foreground">
                  {isZh
                    ? `优先行动（最多 3 项 · 当前 ${String(brief.topActions.length)} 项）`
                    : `Top Priority Actions (${String(brief.topActions.length)}/3)`}
                </h3>
                {brief.topActions.length === 0 ? (
                  <p className="text-12 text-muted-foreground">
                    {isZh
                      ? "在当前可用资料内未发现时段重叠或待催办事项。"
                      : "No time overlaps or pending action items found in currently selected materials."}
                  </p>
                ) : (
                  brief.topActions.map((act) => (
                    <div
                      key={act.rank}
                      data-testid={`brief-top-action-${String(act.rank)}`}
                      className={cn(
                        "flex flex-col gap-2 rounded-control border border-border bg-card p-3 transition-colors duration-base",
                        act.category === "verified_conflict" && "border-control-outline",
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={
                            act.category === "verified_conflict"
                              ? "danger"
                              : act.category === "needs_verification"
                                ? "attention"
                                : "primary"
                          }
                        >
                          {act.category === "verified_conflict"
                            ? isZh
                              ? "已核实时段冲突"
                              : "Verified overlap"
                            : act.category === "needs_verification"
                              ? isZh
                                ? "待核实缺口"
                                : "Needs verification"
                              : isZh
                                ? "有效承诺"
                                : "Active commitment"}
                        </Badge>
                        {act.isSuggestion ? (
                          <Badge tone="outline">{isZh ? "建议" : "Suggestion"}</Badge>
                        ) : null}
                      </div>
                      <p className="text-13 leading-relaxed text-card-foreground">{act.summary}</p>

                      {/* 关联的冲突双方案明细 */}
                      {act.category === "verified_conflict" && brief.timeConflicts[0] ? (
                        <div className="flex flex-col gap-1 rounded-control bg-muted p-2.5 text-12 text-card-foreground">
                          <p>
                            <span className="font-medium">{isZh ? "主建议：" : "Option 1: "}</span>
                            {brief.timeConflicts[0].recommendedOption}
                          </p>
                          <p>
                            <span className="font-medium">{isZh ? "备选方案：" : "Option 2: "}</span>
                            {brief.timeConflicts[0].alternativeOption}
                          </p>
                          <p className="text-muted-foreground">
                            <AlertTriangle aria-hidden="true" className="mr-1 inline h-3.5 w-3.5" />
                            <span>{isZh ? "待确认：" : "Missing: "}</span>
                            {brief.timeConflicts[0].missingConfirmation}
                          </p>
                        </div>
                      ) : null}

                      {/* 证据角标与项目直达链接 */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {act.citationRefCodes.map((code) => {
                          const cit = citationByCode.get(code);
                          return (
                            <Button
                              key={code}
                              size="xs"
                              variant="outline"
                              onClick={() => (cit ? openCitationSource(cit) : undefined)}
                              data-testid={`brief-citation-${code}`}
                            >
                              <span>[{code}]</span>
                              {cit?.projectName ? (
                                <span className="text-muted-foreground">{cit.projectName}</span>
                              ) : null}
                            </Button>
                          );
                        })}
                        {act.citationRefCodes
                          .map((code) => citationByCode.get(code)?.projectId)
                          .filter((pid): pid is string => Boolean(pid))
                          .filter((pid, idx, arr) => arr.indexOf(pid) === idx)
                          .map((pid) => (
                            <Button
                              key={pid}
                              asChild
                              size="xs"
                              variant="ghost"
                            >
                              <Link
                                href={`/projects/${encodeURIComponent(pid)}`}
                                data-testid="brief-return-project-link"
                              >
                                <span>{isZh ? "打开项目工作台" : "Open project"}</span>
                                <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                              </Link>
                            </Button>
                          ))}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* 已完成看板任务折叠区（不再催办） */}
              {brief.completedTasks.length > 0 ? (
                <div
                  className="flex flex-col gap-2 rounded-control border border-border-subtle bg-muted p-3"
                  data-testid="brief-completed-tasks"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-12 font-medium text-card-foreground">
                      <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-brand-ink" />
                      <span>
                        {isZh
                          ? `已就绪项（${String(brief.completedTasks.length)} 项已完成，不再催办）`
                          : `Completed tasks (${String(brief.completedTasks.length)}, not urged)`}
                      </span>
                    </span>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setCompletedOpen((prev) => !prev)}
                      aria-expanded={completedOpen}
                    >
                      {completedOpen
                        ? isZh
                          ? "折叠"
                          : "Hide"
                        : isZh
                          ? "查看"
                          : "Show"}
                    </Button>
                  </div>
                  {completedOpen ? (
                    <ul className="flex flex-col gap-1.5 text-12 text-muted-foreground">
                      {brief.completedTasks.map((t) => (
                        <li key={t.taskId} className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            [{t.refCode}] {t.title}
                          </span>
                          <Button asChild size="xs" variant="ghost">
                            <Link href={`/projects/${encodeURIComponent(t.projectId)}`}>
                              <span>{isZh ? "查看原任务" : "View task"}</span>
                              <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                            </Link>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      <ClaimSourceDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        data={drawerData}
        loading={drawerLoading}
        error={drawerError}
      />
    </section>
  );
}

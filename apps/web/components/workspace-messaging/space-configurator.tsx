"use client";

import * as React from "react";
import { Box, Building2, Monitor, Plus, Search, Sparkles, Sun, Trash2, X } from "lucide-react";
import { STEELCASE_20_SPACES } from "@repo/contracts/steelcase-spaces";
import type {
  BusinessWorkScenario,
  MonitorDataSource,
  SpaceSizeTier,
  SpatialOfficeConfig,
  SpatialPropPlacement,
  SteelcaseZone,
} from "@repo/contracts/workspace-spatial-3d";

const SCENARIO_LABELS: Record<BusinessWorkScenario | "all", string> = {
  all: "全部业务场景",
  executive: "经营决策",
  innovation: "创新共创",
  project_management: "项目管理",
  operations: "日常运营",
};
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const ZONE_LABELS: Record<SteelcaseZone | "all", string> = {
  all: "全部 (20)",
  focus: "专注 Focus",
  collaborate: "协作 Collaborate",
  social: "社交 Social",
  learn: "共创 Learn",
  rejuvenate: "休憩 Rejuvenate",
};

const MONITOR_SOURCES: readonly { id: MonitorDataSource; label: string }[] = [
  { id: "whiteboard", label: "共享白板" },
  { id: "kpi_dashboard", label: "KPI 数据看板" },
  { id: "burndown_chart", label: "冲刺燃尽图" },
  { id: "code_metrics", label: "CI/CD 遥测" },
  { id: "ai_insights", label: "AI 洞察简报" },
  { id: "team_activity", label: "团队在线动态" },
  { id: "custom_note", label: "自定义文字屏" },
];

const PROP_TEMPLATES: readonly { kind: SpatialPropPlacement["kind"]; label: string; sand3dAssetId?: string }[] = [
  { kind: "sand3d_glb", label: "Sand3D 工业原型模型", sand3dAssetId: "sand3d-bracket" },
  { kind: "plant", label: "亲生物绿植" },
  { kind: "coffee_bar", label: "WorkCafé 咖啡吧台" },
  { kind: "standing_desk", label: "电动升降桌" },
  { kind: "acoustic_screen", label: "声学隔断屏风" },
  { kind: "sofa", label: "社交软沙发" },
  { kind: "ai_pedestal", label: "AI 全息中枢台" },
];

const AI_PROMPT_PRESETS = [
  "10人暗夜敏捷作战室，配4块KPI与CI遥测大屏",
  "温暖木质设计思维共创工作坊，加亲生物绿植与白板",
  "轻松 WorkCafé 咖啡社交区，适合团队轻松聊天",
] as const;

export const SpaceConfiguratorDrawer = React.memo(function SpaceConfiguratorDrawer({
  config,
  onSave,
  onAiDesign,
  onClose,
}: {
  config: SpatialOfficeConfig;
  onSave: (next: Omit<SpatialOfficeConfig, "spaceConfigId" | "updatedAt">) => Promise<void>;
  onAiDesign: (prompt: string) => Promise<{ config: SpatialOfficeConfig; rationale: string }>;
  onClose: () => void;
}) {
  const [tab, setTab] = React.useState<"spaces" | "monitors" | "props" | "ai">("spaces");
  const [draft, setDraft] = React.useState<SpatialOfficeConfig>(config);
  const [zoneFilter, setZoneFilter] = React.useState<SteelcaseZone | "all">("all");
  const [scenarioFilter, setScenarioFilter] = React.useState<BusinessWorkScenario | "all">("all");
  const [sizeFilter, setSizeFilter] = React.useState<SpaceSizeTier | "all">("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [aiPrompt, setAiPrompt] = React.useState("");
  const [aiRationale, setAiRationale] = React.useState<string | null>(null);
  const [aiError, setAiError] = React.useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = React.useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    setDraft(config);
  }, [config]);

  const filteredSpaces = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return STEELCASE_20_SPACES.filter(
      (s) =>
        (zoneFilter === "all" || s.steelcaseZone === zoneFilter) &&
        (scenarioFilter === "all" || s.businessScenario === scenarioFilter) &&
        (sizeFilter === "all" || s.size === sizeFilter) &&
        (!q ||
          s.name.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          s.styleLabel.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q)),
    );
  }, [zoneFilter, scenarioFilter, sizeFilter, searchQuery]);

  const applySave = async (next: SpatialOfficeConfig = draft) => {
    setBusy(true);
    setSaveFeedback(null);
    try {
      await onSave({
        scopeKind: next.scopeKind,
        scopeId: next.scopeId,
        templateId: next.templateId,
        customName: next.customName,
        ambientLighting: next.ambientLighting,
        monitors: next.monitors,
        props: next.props,
        aiHostEnabled: next.aiHostEnabled,
        socialRadiusMeters: next.socialRadiusMeters,
      });
      setSaveFeedback({ kind: "ok", text: "已保存空间配置并实时同步到 3D 场景" });
    } catch {
      setSaveFeedback({ kind: "err", text: "保存失败，请检查网络后重试" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      aria-label="3D 办公空间配置器"
      data-testid="spatial-office-configurator"
      className="animate-wsx-panel-in motion-reduce:animate-none flex h-full w-full flex-col border-l border-border bg-panel md:w-96"
    >
      <header className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Building2 className="h-4 w-4 text-primary" />3D 办公空间配置
        </div>
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={onClose} aria-label="关闭空间配置">
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="flex shrink-0 gap-1 border-b border-border px-3 py-2">
        {([
          { id: "spaces", label: "20 空间", icon: Building2 },
          { id: "monitors", label: `多屏 (${draft.monitors.length})`, icon: Monitor },
          { id: "props", label: `Sand3D (${draft.props.length})`, icon: Box },
          { id: "ai", label: "AI 布置", icon: Sparkles },
        ] as const).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors",
                tab === t.id ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-card-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5" />{t.label}
            </button>
          );
        })}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3.5 text-xs">
        {tab === "ai" && (
          <div className="space-y-3">
            <p className="text-muted-foreground">
              用一句话描述你的团队规模、工作模式与数据屏需求，AI 空间架构师会依据现代五大工作空间理论自动匹配并布置 3D 办公空间。
            </p>
            <textarea
              rows={3}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="例如：帮我布置一个 10 人暗夜敏捷作战室，配 4 块 KPI 和 CI 遥测大屏，加一台 Sand3D 原型和绿植"
              className="w-full rounded-lg border border-border bg-background p-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="flex flex-wrap gap-1">
              {AI_PROMPT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAiPrompt(preset)}
                  className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-card-foreground"
                >
                  示例：{preset.slice(0, 14)}…
                </button>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              className="w-full gap-1.5"
              disabled={busy || aiPrompt.trim().length < 2}
              onClick={() => {
                setBusy(true);
                setAiError(null);
                void onAiDesign(aiPrompt.trim())
                  .then((res) => {
                    setDraft(res.config);
                    setAiRationale(res.rationale);
                    setSaveFeedback({ kind: "ok", text: "AI 空间方案已生成并应用" });
                  })
                  .catch(() => {
                    setAiError("AI 空间设计生成失败，请稍后重试或换一句描述。");
                  })
                  .finally(() => setBusy(false));
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />{busy ? "AI 正在设计空间…" : "✨ AI 一键布置 3D 空间"}
            </Button>
            {aiError && (
              <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-destructive">
                {aiError}
              </div>
            )}
            {aiRationale && (
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 leading-relaxed text-card-foreground">
                <p className="mb-1 font-semibold text-primary">AI 空间设计说明</p>
                <p>{aiRationale}</p>
              </div>
            )}
          </div>
        )}

        {tab === "spaces" && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索空间名称、编号或风格（如 咖啡 / 暗夜 / 作战室）"
                aria-label="搜索空间"
                className="h-8 pl-8 pr-7 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="清空搜索词"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:text-card-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {(Object.keys(SCENARIO_LABELS) as (BusinessWorkScenario | "all")[]).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setScenarioFilter(sc)}
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] transition-colors",
                    scenarioFilter === sc ? "bg-primary font-medium text-primary-foreground" : "bg-muted text-muted-foreground hover:text-card-foreground",
                  )}
                >
                  {SCENARIO_LABELS[sc]}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {(Object.keys(ZONE_LABELS) as (SteelcaseZone | "all")[]).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoneFilter(z)}
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] transition-colors",
                    zoneFilter === z ? "bg-secondary font-medium text-card-foreground" : "bg-muted/60 text-muted-foreground hover:bg-muted",
                  )}
                >
                  {ZONE_LABELS[z]}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-muted-foreground">尺寸：</span>
              {(["all", "S", "M", "L", "XL"] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setSizeFilter(sz)}
                  className={cn(
                    "rounded px-2 py-0.5 text-[11px] transition-colors",
                    sizeFilter === sz ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-card-foreground",
                  )}
                >
                  {sz === "all" ? "全部" : sz}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              {filteredSpaces.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-4 text-center">
                  <p className="text-muted-foreground">没有匹配当前筛选条件的空间模板</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-2 h-7 text-xs"
                    onClick={() => {
                      setSearchQuery("");
                      setZoneFilter("all");
                      setScenarioFilter("all");
                      setSizeFilter("all");
                    }}
                  >
                    清空筛选
                  </Button>
                </div>
              ) : (
                filteredSpaces.map((sp) => {
                  const selected = draft.templateId === sp.templateId;
                  return (
                    <button
                      key={sp.templateId}
                      type="button"
                      onClick={() => {
                        const next: SpatialOfficeConfig = {
                          ...draft,
                          templateId: sp.templateId,
                          customName: sp.name,
                          monitors: [...sp.defaultMonitors],
                          props: [...sp.defaultProps],
                        };
                        setDraft(next);
                        void applySave(next);
                      }}
                      className={cn(
                        "block w-full rounded-xl border p-2.5 text-left transition-colors",
                        selected ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-muted/50",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-card-foreground">{sp.code} · {sp.name}</span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">{sp.size} · {sp.capacity}人</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{sp.styleLabel}</p>
                      <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground/90">{sp.description}</p>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {tab === "monitors" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-medium">空间数据显示器（最多 6 块）</span>
              {draft.monitors.length < 6 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 gap-1 px-2 text-[11px]"
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      monitors: [
                        ...p.monitors,
                        { slotId: `mon-${Date.now()}`, title: `数据屏 #${p.monitors.length + 1}`, source: "kpi_dashboard", enabled: true },
                      ],
                    }))
                  }
                >
                  <Plus className="h-3 w-3" />加一块屏
                </Button>
              )}
            </div>

            {draft.monitors.map((mon, idx) => (
              <div key={mon.slotId} className="space-y-2 rounded-lg border border-border bg-card p-2.5">
                <div className="flex items-center gap-1.5">
                  <Input
                    value={mon.title}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        monitors: p.monitors.map((m, i) => (i === idx ? { ...m, title: e.target.value } : m)),
                      }))
                    }
                    className="h-7 flex-1 text-xs"
                  />
                  {draft.monitors.length > 1 && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive"
                      aria-label="删除显示器"
                      onClick={() => setDraft((p) => ({ ...p, monitors: p.monitors.filter((_, i) => i !== idx) }))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {MONITOR_SOURCES.map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          monitors: p.monitors.map((m, i) => (i === idx ? { ...m, source: src.id } : m)),
                        }))
                      }
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] transition-colors",
                        mon.source === src.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-card-foreground",
                      )}
                    >
                      {src.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            <div className="space-y-1.5 border-t border-border pt-2">
              <p className="flex items-center gap-1 font-medium"><Sun className="h-3.5 w-3.5" />灯光氛围</p>
              <div className="grid grid-cols-2 gap-1.5">
                {([
                  { id: "daylight", label: "自然日光" },
                  { id: "warm_sunset", label: "暖橘落日" },
                  { id: "night_focus", label: "暗夜专注" },
                  { id: "neon_cyber", label: "赛博霓虹" },
                ] as const).map((l) => (
                  <Button
                    key={l.id}
                    type="button"
                    size="sm"
                    variant={draft.ambientLighting === l.id ? "primary" : "outline"}
                    className="h-7 text-xs"
                    onClick={() => setDraft((p) => ({ ...p, ambientLighting: l.id }))}
                  >
                    {l.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "props" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="font-medium">添加 3D 原型与办公空间道具（最多 24 个）</p>
              <span className="text-[11px] text-muted-foreground">{draft.props.length}/24</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {PROP_TEMPLATES.map((tpl) => (
                <Button
                  key={tpl.label}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={draft.props.length >= 24}
                  className="h-8 justify-start gap-1 text-[11px]"
                  onClick={() => {
                    if (!(draft.props.length < 24)) return;
                    const angle = draft.props.length * 1.1;
                    setDraft((p) => {
                      if (p.props.length >= 24) return p;
                      return {
                        ...p,
                        props: [
                          ...p.props,
                          {
                            propId: `prop-${Date.now()}`,
                            kind: tpl.kind,
                            label: tpl.label,
                            sand3dAssetId: tpl.sand3dAssetId,
                            x: Number((Math.cos(angle) * 3.2).toFixed(2)),
                            y: tpl.kind === "sand3d_glb" ? 1.0 : 0,
                            z: Number((Math.sin(angle) * 2.2).toFixed(2)),
                            yawDeg: Math.round((angle * 45) % 360),
                            scale: 1,
                          },
                        ],
                      };
                    });
                  }}
                >
                  <Plus className="h-3 w-3 shrink-0" /><span className="truncate">{tpl.label}</span>
                </Button>
              ))}
            </div>

            <div className="space-y-1.5 border-t border-border pt-2">
              <p className="font-medium">当前已放置 ({draft.props.length})</p>
              {draft.props.map((pr, idx) => (
                <div key={pr.propId} className="flex items-center justify-between rounded-md border border-border bg-card px-2.5 py-1.5">
                  <span className="truncate">{pr.label} ({pr.x}, {pr.z})</span>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6 text-destructive"
                    aria-label="移除道具"
                    onClick={() => setDraft((p) => ({ ...p, props: p.props.filter((_, i) => i !== idx) }))}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {saveFeedback && (
        <div
          role="status"
          className={cn(
            "animate-wsx-card-enter motion-reduce:animate-none mx-3 mb-2 rounded-lg border px-2.5 py-1.5 text-[11px]",
            saveFeedback.kind === "ok"
              ? "border-success/40 bg-success/10 text-success"
              : "border-destructive/40 bg-destructive/10 text-destructive",
          )}
        >
          {saveFeedback.text}
        </div>
      )}

      <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border p-3">
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>关闭</Button>
        <Button type="button" size="sm" disabled={busy} onClick={() => void applySave()}>
          {busy ? "保存中…" : "应用并保存空间"}
        </Button>
      </footer>
    </aside>
  );
});

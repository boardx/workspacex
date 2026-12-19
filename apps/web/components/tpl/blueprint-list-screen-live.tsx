"use client";
import { localizeBlueprintCopy } from "@/lib/i18n/blueprint-copy";

import { useI18n } from "@/lib/i18n/provider";

import { TemplateStateFilter, TemplateViewSwitch } from "@/components/admin/template-library-controls";
import { ResourceCard } from "@/components/ui/resource-card";
import * as React from "react";
import Link from "next/link";
import { Copy, Flag, Pencil, Plus, RefreshCw, Search, Workflow, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api-client";
import { useSession } from "@/components/session/session-provider";
import {
  listBlueprints,
  createBlueprint,
  BLUEPRINT_STATE_LABEL,
  DURATION_TIER_LABEL,
  type BlueprintRow,
} from "@/lib/live-blueprints";

/**
 * BP-05（F1xx，track P P1）—— 「项目模板」生产入口（`/tpl/list`）真实接线。
 * BP-06：补上「编辑设计」真实链接（`/tpl/designer` 已能接受 `blueprintId` 参数）。
 *
 * ## 与原型 `BlueprintListScreen`（`lib/mock/tpl.ts`）的关系
 *
 * 那个组件仍然是 ADR-023 签核材料，继续挂在 `/tpl?screen=list` 原型切换器路径下，
 * 服务七态预览 + 卡片网格/标签过滤的视觉签核（#1158）——**不动它**。本组件是它的
 * 生产替身，只画契约 `BlueprintRow` 真实有的字段，不编 `tags`（那是原型探索性字段，
 * 契约没有）。
 *
 * ## 这次接了什么、没接什么
 *
 * 接：`GET /blueprints` 列表、`POST /blueprints`（origin=blank 新建 / origin=copy 复制）、
 *   「编辑设计」真实链到 `/tpl/designer?blueprintId=`（BP-06 已让该页面读真实数据）。
 * 没接：
 *   · 「从项目反向生成」——后端如实拒绝 `DEPENDENCY_UNAVAILABLE`（BP-01 头注），
 *     本屏直接不提供这个入口，不做一个点了必错的按钮。
 *   · 归档/删除——`availableActions` 由服务端派生，BP-01 至今恒返回空数组
 *     （对应端点还没实现），所以真实数据里这两个动作永远不出现，不是本屏忘画。
 *   · 换时长档位——设计器页面还没有对应交互入口（契约缺口 T13 已被 F186 解决，
 *     纯粹是前端交互还没做），见 `live-blueprints.ts` 头注。
 */
type BlueprintViewMode = "card" | "list";
type BlueprintFilter = "all" | BlueprintRow["state"];
const stateOptions: BlueprintFilter[] = ["all", "published", "draft", "archived"];

export function BlueprintListScreenLive() {
  const { session } = useSession();
  if (!session) throw new Error("BlueprintListScreenLive requires an authenticated session");
  return <ProjectTemplateLibrary key={session.currentOrgId} orgId={session.currentOrgId} />;
}

function ProjectTemplateLibrary({ orgId }: { orgId: string }) {
  const { t: blueprintI18n, locale } = useI18n();
  const searchInput = React.useRef<HTMLInputElement>(null);
  const [query, setQuery] = React.useState("");
  const [state, setState] = React.useState<BlueprintFilter>("all");
  const [order, setOrder] = React.useState("default");
  const [duration, setDuration] = React.useState("");
  const filtering = Boolean(query.trim() || duration || state !== "all");
  function resetFilters() {
    setDuration("");
    setQuery("");
    setState("all");
  }
  function clearFilters() {
    resetFilters();
    searchInput.current?.focus();
  }

  // 后台管理界面统一标准（2026-08-15，人类原话：「卡片也可以切换为列表」）——
  // 与 skill/agent 等其余后台模块同一套 data-testid 命名：
  // `admin-<module>-view-container` 包容器，`admin-<module>-view-toggle-card|list` 两个切换按钮。
  const [viewMode, setViewMode] = React.useState<BlueprintViewMode>("card");

  const [rows, setRows] = React.useState<BlueprintRow[] | null>(null);
  const [listError, setListError] = React.useState<string | null>(null);
  const [listBusy, setListBusy] = React.useState(false);

  const [creating, setCreating] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [createBusy, setCreateBusy] = React.useState(false);
  const [copying, setCopying] = React.useState<string | null>(null);
  const [created, setCreated] = React.useState<{ id: string; name: string } | null>(null);
  const [copyError, setCopyError] = React.useState<string | null>(null);
  const request = React.useRef<symbol | null>(null);
  const newButton = React.useRef<HTMLButtonElement>(null);
  const nameInput = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => { if (creating) nameInput.current?.focus(); }, [creating]);
  const closeCreate = () => {
    setCreating(false);
    setCreateError(null);
    setNewName("");
    newButton.current?.focus();
  };

  const refresh = React.useCallback(async (org: string) => {
    if (org === "") return;
    const ticket = Symbol();
    request.current = ticket;
    setListBusy(true);
    setListError(null);
    try {
      const out = await listBlueprints(org);
      if (request.current === ticket) {
        setRows([...out]);
        setDuration(previous => out.some(row => row.durationTier === previous) ? previous : "");
      }
    } catch (e) {
      if (request.current === ticket) setListError(describeError(e));
    } finally {
      if (request.current === ticket) setListBusy(false);
    }
  }, []);

  React.useEffect(() => {
    setRows(null);
    void refresh(orgId);
    return () => { request.current = null; };
  }, [orgId, refresh]);

  const submitCreate = async () => {
    if (createBusy || copying) return;
    if (newName.trim() === "") {
      setCreateError("名称不能为空");
      nameInput.current?.focus();
      return;
    }
    setCreated(null);
    setCopyError(null);
    setCreateBusy(true);
    setCreateError(null);
    try {
      const name = newName.trim();
      const out = await createBlueprint({ orgId, name, origin: "blank", sourceId: null });
      setCreated({ id: out.blueprintId, name });
      closeCreate();
      resetFilters();
      await refresh(orgId);
    } catch (e) {
      setCreateError(describeError(e));
    } finally {
      setCreateBusy(false);
    }
  };

  const copyOne = async (source: BlueprintRow) => {
    if (copying || createBusy) return;
    setCopying(source.blueprintId);
    setCopyError(null);
    setCreated(null);
    const name = blueprintI18n("blueprintFlow.copyName", { name: source.name });
    try {
      const out = await createBlueprint({
        orgId,
        name,
        origin: "copy",
        sourceId: source.blueprintId,
      });
      setCreated({ id: out.blueprintId, name });
      resetFilters();
      await refresh(orgId);
    } catch (e) {
      setCopyError(source.name + " · " + localizeBlueprintCopy(blueprintI18n, describeError(e)));
    } finally {
      setCopying(null);
    }
  };

  const terms = query.normalize("NFKC").toLocaleLowerCase(locale).split(/\s+/u).filter(Boolean);
  const tiers = Array.from(new Set((rows ?? []).map(row => row.durationTier)));
  const hasDuration = duration !== "";
  const visible = (rows ?? []).filter(row => {
    if (state !== "all" && state !== row.state) return false;
    if (hasDuration && row.durationTier !== duration) return false;
    if (!terms.length) return true;
    const text = [row.name, row.blueprintId].join(" ").normalize("NFKC").toLocaleLowerCase(locale);
    return terms.every(term => text.includes(term));
  });
  if (order === "name") visible.sort((a,b) => a.name.localeCompare(b.name, locale, { numeric: true, sensitivity: "base" }));
  if (order === "uses") visible.sort((a,b) => b.appliedProjectCount - a.appliedProjectCount);
  if (order === "version") visible.sort((a,b) => b.versionNumber - a.versionNumber);

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-screen-2xl flex-col gap-5 px-4 py-5 sm:px-6 lg:gap-6 lg:px-9 lg:py-8" data-testid="tpl-live-screen">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-24 font-semibold tracking-tight md:text-30">{blueprintI18n("adminNavigation.item.blueprint")}</h1>
          <p className="text-13 text-muted-foreground">{blueprintI18n("blueprintFlow.templateInfo")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="primary" ref={newButton} aria-expanded={creating} data-testid="tpl-live-new" onClick={() => { setCreating(true); nameInput.current?.focus(); }}>
            <Plus aria-hidden className="h-4 w-4" />{blueprintI18n("blueprintFlow.newTemplate")}
          </Button>
          <Button size="sm" variant="outline" data-testid="tpl-live-refresh" onClick={() => refresh(orgId)} disabled={listBusy}>
            <RefreshCw aria-hidden className="h-4 w-4" />{listBusy ? blueprintI18n("brain.loading") : blueprintI18n("adminCommon.refresh")}
          </Button>
        </div>
      </header>

      <TemplateStateFilter
        prefix="tpl-live"
        options={stateOptions.map(value => ({
          value, label: value === "all" ? blueprintI18n("blueprintFlow.allTemplates") : localizeBlueprintCopy(blueprintI18n, BLUEPRINT_STATE_LABEL[value]),
        }))}
        active={state}
        onChange={setState}
      />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <label className="relative flex min-w-0 flex-1 basis-full items-center sm:min-w-48 sm:basis-48">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground" />
          <Input ref={searchInput} type="search" className="h-9 w-full pl-8 text-13" data-testid="tpl-live-search"
            aria-describedby="tpl-live-stats"
            value={query} onChange={event => setQuery(event.target.value)}
            placeholder={blueprintI18n("blueprintFlow.findTemplate")} aria-label={blueprintI18n("blueprintFlow.findTemplate")} />
        </label>
        {(tiers.length > 1 || hasDuration) && (
          <select className="h-9 max-w-full rounded-control border bg-card px-2 text-13" data-testid="tpl-live-duration"
            value={hasDuration ? duration : ""} onChange={event => setDuration(event.target.value)}
            aria-label={blueprintI18n("blueprintFlow.filterByDuration")}>
            <option value="">{blueprintI18n("blueprintFlow.durationFilter")}</option>
            {tiers.map(tier => <option key={tier} value={tier}>{localizeBlueprintCopy(blueprintI18n, DURATION_TIER_LABEL[tier])}</option>)}
          </select>
        )}
        <select className="h-9 min-w-0 rounded-control border bg-background px-2 text-13"
          data-testid="tpl-live-sort" value={order} onChange={event => setOrder(event.target.value)}
          aria-label={blueprintI18n("blueprintFlow.templateOrder")}>
          <option value="default">{blueprintI18n("blueprintFlow.defaultSort")}</option>
          <option value="name">{blueprintI18n("blueprintFlow.nameSort")}</option>
          <option value="uses">{blueprintI18n("blueprintFlow.mostUsed")}</option>
          <option value="version">{blueprintI18n("blueprintFlow.versionSort")}</option>
        </select>
        <TemplateViewSwitch module="blueprint" value={viewMode} onChange={setViewMode} />
        {filtering && visible.length > 0 && <Button variant="ghost" size="sm" onClick={clearFilters} data-testid="tpl-live-reset">
          {blueprintI18n("aiCatalog.clearFilters")}
        </Button>}
        <span id="tpl-live-stats" role="status" aria-live="polite" aria-atomic="true" className="ml-auto text-12 tabular-nums text-muted-foreground" data-testid="tpl-live-stats">
          {rows === null ? (listBusy ? blueprintI18n("brain.loading") : "—") : filtering ? blueprintI18n("blueprintFlow.matchesOf", { count: visible.length, total: rows.length }) : blueprintI18n("blueprintFlow.value1Items", { value1: String(visible.length) })}
        </span>
      </div>

      {creating && (
        <Card data-testid="tpl-live-create-form">
          <CardContent className="flex flex-col gap-2 p-3">
            <Label htmlFor="tpl-live-new-name">{blueprintI18n("blueprintFlow.startFromBlankTemplateName")}</Label>
            <form className="flex flex-wrap items-center gap-2"
              onSubmit={event => { event.preventDefault(); void submitCreate(); }}
              onKeyDown={event => { if (event.key === "Escape" && !event.nativeEvent.isComposing && !createBusy) closeCreate(); }}>
              <Input
                className="min-w-0 flex-1 basis-full sm:basis-64" ref={nameInput} readOnly={createBusy}
                aria-invalid={!!createError} aria-describedby={createError ? "tpl-live-create-error" : undefined}
                id="tpl-live-new-name"
                value={newName}
                onChange={(e) => { setNewName(e.target.value); setCreateError(null); }}
                placeholder={blueprintI18n("blueprintFlow.eGClientCoCreationWorkshop")}
                data-testid="tpl-live-new-name"
              />
              <Button size="sm" variant="primary" type="submit" disabled={createBusy || copying !== null} data-testid="tpl-live-create-submit">
                {createBusy ? blueprintI18n("itv.create.pending") : blueprintI18n("projects.create")}
              </Button>
              <Button size="sm" variant="ghost" type="button" onClick={closeCreate} disabled={createBusy}>{blueprintI18n("aboutMemory.cancel")}</Button>
            </form>
            {createError !== null && (
              <p className="text-11 text-destructive" role="alert" id="tpl-live-create-error" data-testid="tpl-live-create-error">{localizeBlueprintCopy(blueprintI18n, createError)}</p>
            )}
          </CardContent>
        </Card>
      )}

      {created && <div role="status" className="flex flex-wrap items-center gap-2 rounded-control border bg-card p-3 text-13" data-testid="tpl-live-created">
        <span className="min-w-0 flex-1 break-words">{blueprintI18n("blueprintFlow.templateSaved", { name: created.name })}</span>
        <Button size="sm" variant="outline" asChild>
          <Link href={`/tpl/designer?blueprintId=${encodeURIComponent(created.id)}`}>{blueprintI18n("blueprintFlow.editDesign")}</Link>
        </Button>
        <Button type="button" size="sm" variant="ghost" aria-label={blueprintI18n("blueprintFlow.dismissTemplateSaved")}
          data-testid="tpl-live-dismiss-created" onClick={() => { setCreated(null); searchInput.current?.focus(); }}>
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>}
      {copyError && <p className="break-words text-13 text-destructive" role="alert" data-testid="tpl-live-copy-error">{copyError}</p>}
      {listError !== null && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-13 text-destructive" data-testid="tpl-live-list-error">
          {localizeBlueprintCopy(blueprintI18n, listError)}
          {rows !== null && <span>{blueprintI18n("blueprintFlow.previousRows")}</span>}
          <Button variant="outline" size="sm" data-testid="tpl-live-retry" onClick={() => void refresh(orgId)}>{blueprintI18n("blueprintFlow.retryList")}</Button>
        </div>
      )}

      <div data-testid="admin-blueprint-view-container" aria-busy={listBusy}>
        {rows === null ? (
          <div className="rounded-lg border border-dashed border-border py-10 text-center text-12 text-muted-foreground" data-testid="tpl-live-empty">
            {listBusy ? blueprintI18n("brain.loading") : listError !== null ? blueprintI18n("orgMembers.loadFailed") : blueprintI18n("blueprintFlow.noTemplatesYet")}
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border py-10 text-center text-12 text-muted-foreground" data-testid="tpl-live-empty">{blueprintI18n("blueprintFlow.thisOrganizationHasNoProjectTemplatesSelectNewTemplateIn")}</div>
        ) : !visible.length ? (
          <div className="space-y-3 rounded-card border border-dashed px-4 py-10 text-center text-13 text-muted-foreground" data-testid="tpl-live-no-results">
            <p>{blueprintI18n("blueprintFlow.noResults")}</p>
            <Button variant="outline" onClick={clearFilters} data-testid="tpl-live-reset">{blueprintI18n("aiCatalog.clearFilters")}</Button>
          </div>
        ) : viewMode === "card" ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="tpl-live-grid">
            {visible.map((row) => (
              <BlueprintLiveCard key={row.blueprintId} row={row} onCopy={() => void copyOne(row)}
                busy={copying === row.blueprintId} disabled={createBusy || copying !== null} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-2" data-testid="tpl-live-list">
            {visible.map((row) => (
              <BlueprintLiveListRow key={row.blueprintId} row={row} onCopy={() => void copyOne(row)}
                busy={copying === row.blueprintId} disabled={createBusy || copying !== null} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** List responses expose a segment count and duration tier, not individual agenda content. */
function AgendaPreview({ row }: { row: BlueprintRow }) {
  const count = row.agendaSegmentCount;
  const tone = row.state === "published" ? "bg-success/10 text-success" : "bg-ai-tint text-ai-tint-foreground";
  return (
    <div className={"flex h-40 items-center justify-center gap-0.5 px-5 " + tone} aria-hidden>
      {count === 0 && <Workflow className="h-10 w-10" strokeWidth={1.4} />}
      {Array.from({ length: Math.min(5, count) }, (_, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span className="h-px max-w-8 flex-1 bg-current opacity-50" />}
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-card text-13 font-medium tabular-nums shadow-sm">
            {count > 5 && i === 4 ? "+" + (count - 4) : i + 1 === count ? <Flag className="h-4 w-4" /> : String(i + 1).padStart(2, "0")}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}

type RowProps = { row: BlueprintRow; onCopy: () => void; busy: boolean; disabled: boolean };

function BlueprintLiveCard({ row, onCopy, busy, disabled }: RowProps) {
 const { t: blueprintI18n } = useI18n();

  return (
    <ResourceCard
      testId={`tpl-live-card-${row.blueprintId}`}
      title={row.name}
      headingLevel={2}
      titleHref={`/tpl/designer?blueprintId=${encodeURIComponent(row.blueprintId)}`}
      media={<AgendaPreview row={row} />}
      titleTestId="tpl-live-card-name"
      subtitle={blueprintI18n("blueprintFlow.value1Value2Segments", { value1: String(localizeBlueprintCopy(blueprintI18n, DURATION_TIER_LABEL[row.durationTier])), value2: String(row.agendaSegmentCount) })}
      badges={
        <Badge tone="neutral" className={row.state === "published" ? "bg-success/10 text-success" : undefined} data-testid="tpl-live-card-state">
          {localizeBlueprintCopy(blueprintI18n, BLUEPRINT_STATE_LABEL[row.state])}
          {row.state === "published" ? ` v${row.versionNumber}` : ""}
        </Badge>
      }
      meta={
        <>
          <span>{blueprintI18n("blueprintFlow.usageCount", { count: row.appliedProjectCount })} · {row.satisfaction === null ? blueprintI18n("blueprintFlow.satisfaction") : blueprintI18n("blueprintFlow.satisfactionValue12", { value1: String(row.satisfaction.toFixed(1)) })}</span>
          <span data-testid="tpl-live-card-completion">
            {blueprintI18n("blueprintFlow.completionCount", { done: row.completeness.done, total: row.completeness.denominator })}</span>
        </>
      }
      actions={
        <>
          {/* BP-06：designer 页面已能按 blueprintId 读真实数据，链接不再是死指针。 */}
          <Button size="sm" variant="outline" asChild data-testid="tpl-live-card-edit">
            <Link href={`/tpl/designer?blueprintId=${encodeURIComponent(row.blueprintId)}`}>
              <Pencil aria-hidden className="h-3 w-3" />{blueprintI18n("blueprintFlow.editDesign")}</Link>
          </Button>
          {/* ⚠ 不受 `availableActions` 门控：那个字段管的是契约里独立的
              `copyBlueprint`（`POST /blueprints/:id/copy`，未实现）这个动作，
              本按钮走的是另一条已实现路径——`createBlueprint({origin:'copy'})`，
              BP-01 起就真实可用（真库测试覆盖）。两者是契约里两条不同的复制路径
              （同类历史：#991 T9 也记过一次「同一件事两个入口」），本屏用现成能跑的
              那条，不等未实现的 `copyBlueprint` 落地。 */}
          <Button size="sm" variant="outline" onClick={onCopy} disabled={disabled} aria-busy={busy}
            aria-label={blueprintI18n("blueprintFlow.copyTemplate", { name: row.name })} data-testid="tpl-live-card-copy">
            <Copy aria-hidden className="h-3 w-3" />{blueprintI18n(busy ? "blueprintFlow.copying" : "codeFence.copy")}</Button>
          {/* availableActions 由服务端派生（BP-01 头注：前端不得自行决定能不能删/归档）。
              archive/delete/rollback 三项对应的端点还没实现，BP-01 至今恒返回空数组，
              这不是本屏漏画。 */}
        </>
      }
    />
  );
}

/** 列表视图行——与卡片同一份字段，仅布局从网格换成单列横排（人类原话：「卡片也可以切换为列表」）。 */
function BlueprintLiveListRow({ row, onCopy, busy, disabled }: RowProps) {
 const { t: blueprintI18n } = useI18n();

  return (
    <Card data-testid={`tpl-live-list-row-${row.blueprintId}`}>
      <CardContent className="flex flex-wrap items-center gap-3 p-3">
        <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-2 sm:basis-44">
          <Link href={`/tpl/designer?blueprintId=${encodeURIComponent(row.blueprintId)}`} title={row.name}
            aria-label={blueprintI18n("blueprintFlow.openTemplate", { name: row.name })}
            className="truncate text-14 font-semibold underline-offset-4 transition-colors duration-fast hover:underline" data-testid="tpl-live-card-name">{row.name}</Link>
          <Badge tone="neutral" className={row.state === "published" ? "bg-success/10 text-success" : undefined} data-testid="tpl-live-card-state">
            {localizeBlueprintCopy(blueprintI18n, BLUEPRINT_STATE_LABEL[row.state])}
            {row.state === "published" ? ` v${row.versionNumber}` : ""}
          </Badge>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-3 text-11 text-muted-foreground">
          <span>{blueprintI18n("blueprintFlow.value1Value2Segments", { value1: localizeBlueprintCopy(blueprintI18n, DURATION_TIER_LABEL[row.durationTier]), value2: row.agendaSegmentCount })}</span>
          <span>{blueprintI18n("blueprintFlow.usageCount", { count: row.appliedProjectCount })}</span>
          <span>{row.satisfaction === null ? blueprintI18n("blueprintFlow.satisfaction") : blueprintI18n("blueprintFlow.satisfactionValue12", { value1: String(row.satisfaction.toFixed(1)) })}</span>
          <span data-testid="tpl-live-card-completion">{blueprintI18n("blueprintFlow.completionCount", { done: row.completeness.done, total: row.completeness.denominator })}</span>
        </div>
        <Button size="xs" variant="outline" asChild data-testid="tpl-live-card-edit">
          <Link href={`/tpl/designer?blueprintId=${encodeURIComponent(row.blueprintId)}`}>
            <Pencil aria-hidden className="h-3 w-3" />{blueprintI18n("blueprintFlow.editDesign")}
          </Link>
        </Button>
        <Button size="xs" variant="outline" onClick={onCopy} disabled={disabled} aria-busy={busy}
            aria-label={blueprintI18n("blueprintFlow.copyTemplate", { name: row.name })} data-testid="tpl-live-card-copy">
          <Copy aria-hidden className="h-3 w-3" />{blueprintI18n(busy ? "blueprintFlow.copying" : "codeFence.copy")}</Button>
      </CardContent>
    </Card>
  );
}

function describeError(e: unknown): string {
  if (e instanceof ApiError) return e.reasonCode ?? `操作失败（HTTP ${e.status}）`;
  if (e instanceof Error) return e.message;
  return "未知错误";
}

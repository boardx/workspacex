"use client";
import { capabilityCardSpec } from "./capability-card";

/**
 * 后台四个能力目录（Agent / Skill / 模型 / MCP）共用的**卡片目录壳**。
 *
 * 2026-09-02 人类原话：「简化左边的 Agent目录，skill目录，模型，MCP的功能首页，参考
 * 画布模板的首页，简化为一个卡片的列表，通过一个侧边面板来展示当前的实体的内容，
 * 可以增加删除修改，并通过 tag 来过滤和搜索。」
 *
 * 参照物是 `components/canvas/template-admin.tsx`（画布模板库）：
 *   头部（标题 + 计数 + 新建 / 刷新）→ 搜索框 + 标签筛选条 → 卡片网格 → 点卡片打开面板。
 * 那一屏的这几件事在四个目录里各写一遍，就是四份会各自漂移的副本——所以收敛到这里。
 *
 * ## 本组件只负责「壳」，不认识任何一种实体
 *
 * · 数据加载、写操作、权限降噪全部留在调用方；这里只收 `rows` 与三个投影函数
 *   （`keyOf` / `searchTextOf` / `tagsOf`）与两个渲染函数（`renderCard` / `renderDetail`）。
 * · **搜索 + 标签筛选都是纯前端本地过滤**，零网络请求——服务端返回什么就筛什么，
 *   不给任何一个目录发明第二个「按标签查」的读接口。
 * · **标签由现有行实时汇总**（同画布模板库 R2），不是写死的枚举；每个标签后跟数量，
 *   数量基于全部行，不受搜索词与已选标签影响（否则点一个标签之后其它标签的数字会跟着变）。
 *   多选，跨标签是「且」；一个都没选 = 不筛。
 * · 选中的实体用 **key** 记（`selectedKey`），不是把点击时那一份对象存起来——刷新之后
 *   面板要显示服务端最新的那一行，而不是一份已经过期的快照；那一行不在了（比如停用后
 *   被移出目录）面板就自然关掉。
 *
 * ## 与 `entity-view-toggle.tsx`（卡片 / 列表双态）的关系
 *
 * 2026-08-15 那轮要求「卡片也可以切换为列表」，本轮人类点名参照的画布模板库已于
 * 2026-08-26 撤掉表格视图、只剩卡片网格；这次四个目录跟着参照物走，**不再挂切换按钮**。
 * `EntityViewToggle` 文件保留（同类先例：退役组件留痕），本组件不引用它。
 *
 * ## testid 约定（e2e 与既有单测都锚这些名字，改动前先看谁在读）
 *   根容器 `{rootTestId ?? prefix-catalog}` · 搜索框 `{prefix}-search` ·
 *   标签条 `{prefix}-tag-filters` / 单个标签 `{prefix}-tag-filter-{key}` / 清空 `{prefix}-tag-filter-all` ·
 *   网格 `{prefix}-list` · 卡片 `{cardTestId(row)}`（默认 `{prefix}-row-{key}`）·
 *   加载 `{prefix}-loading` · 失败 `{prefix}-error` + `{prefix}-retry` · 真实空态 `{prefix}-empty` ·
 *   筛空 `{prefix}-no-match` · 面板 `{prefix}-detail`（关闭按钮 `{prefix}-detail-close`）。
 */
import { ResourceCard } from "@/components/ui/resource-card";
import { TagFilterBar } from "@/components/ui/tag-filter-bar";
import * as React from "react";
import { ArrowDownAZ, ArrowUpZA, ArrowDownUp, ChevronDown, ChevronRight, ChevronUp, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AdminDrawer } from "./panel";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/provider";

/** 一个可筛选的标签。`key` 进 testid，用英文 slug；`label` 是人看的。 */
export interface CatalogTag {
  readonly key: string;
  readonly label: string;
}

export type CatalogStatus =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "ready" };

export const availabilityLabels = {
  enabled: "aiCatalog.stateEnabled",
  "not-enabled": "aiCatalog.stateNotEnabled",
  disabled: "aiCatalog.stateDisabled",
  unavailable: "aiCatalog.unavailable",
} as const;

export interface EntityCatalogProps<T> {
  /** testid 前缀，如 `admin-agent`。 */
  prefix: string;
  /** 根容器 testid，缺省 `${prefix}-catalog`。 */
  rootTestId?: string;
  title: string;
  /** 标题下一句说明。 */
  description?: React.ReactNode;
  /** 标题上方的一行（组织标识等），由调用方决定要不要。 */
  eyebrow?: React.ReactNode;
  /** 头部右侧的动作（新建 / 导入…），刷新按钮由本组件自己挂。 */
  headerActions?: React.ReactNode;
  /** 头部之下、筛选条之上：操作结果 / 错误提示等。 */
  notices?: React.ReactNode;
  status: CatalogStatus;
  rows: readonly T[];
  /** Include authorized items normally grouped outside the grid during a text search. */
  searchRows?: readonly T[];
  /** Optional display groups, applied after search and tag filtering. */
  groupBy?: (row: T) => { key: string; label: string };
  keyOf: (row: T) => string;
  /** 被搜索的文本（名字、id、描述…拼成一串即可），大小写不敏感。 */
  searchTextOf: (row: T) => string;
  tagsOf: (row: T) => readonly CatalogTag[];
  /** 每一行的卡片内容（结构化字段）。卡片外壳（选中态 / 键盘 / hover）由标准 `ResourceCard` 统一提供，调用方不再自画。 */
  renderCard: (row: T) => EntityCardSpec;
  /** 卡片 testid，缺省 `${prefix}-row-${keyOf(row)}`。 */
  cardTestId?: (row: T) => string;
  refreshing?: boolean;
  onRefresh: () => void;
  /** 服务端真实空态（`rows.length === 0`）时显示的内容。 */
  emptyState: React.ReactNode;
  searchPlaceholder?: string;
  /** 当前打开面板的实体 key；`null` = 面板关着。 */
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  detailTitle: (row: T) => string;
  detailSubtitle?: (row: T) => string;
  renderDetail: (row: T) => React.ReactNode;
  detailFooter?: (row: T) => React.ReactNode;
  detailWidth?: "md" | "lg";
  /** 面板 testid，缺省 `${prefix}-detail`（关闭按钮恒为 `${testid}-close`）。 */
  detailTestId?: string;
  /** 弹窗、确认框等——挂在根容器末尾。 */
  children?: React.ReactNode;
  rowList?: boolean;
  tabs?: React.ReactNode;
  listFooter?: React.ReactNode;
  cardFilters?: { source: string; status: string };
  authorOf?: (row: T) => string;
  hideAuthorFilter?: boolean;
  availabilityOf?: (row: T) => keyof typeof availabilityLabels;
  sourceOf?: (row: T) => string;
  statusOf?: (row: T) => string;
  className?: string;
}

export function EntityCatalog<T>({
  prefix,
  rootTestId,
  title,
  description,
  eyebrow,
  headerActions,
  notices,
  status,
  rows: defaultRows,
  searchRows,
  groupBy,
  keyOf,
  searchTextOf,
  tagsOf,
  renderCard,
  cardTestId,
  refreshing = false,
  onRefresh,
  emptyState,
  searchPlaceholder,
  selectedKey,
  onSelect,
  detailTitle,
  detailSubtitle,
  renderDetail,
  detailFooter,
  detailWidth = "md",
  detailTestId,
  children,
  rowList = false, sourceOf, statusOf, tabs, listFooter, cardFilters, authorOf, hideAuthorFilter, availabilityOf,
  className,
}: EntityCatalogProps<T>) {
  const { t, locale } = useI18n();
  const capabilityKind = prefix.includes("agent") ? "agent" : prefix.includes("skill") ? "skill" : null;
  const [query, setQuery] = React.useState("");
  const rows = query.trim() && searchRows ? searchRows : defaultRows;
  const [activeTags, setActiveTags] = React.useState<ReadonlySet<string>>(() => new Set());

  // 标签汇总基于全部行——见文件头「数量不受搜索词与已选标签影响」。
  const tagIndex = React.useMemo(() => {
    const index = new Map<string, { label: string; count: number }>();
    for (const row of rows) {
      for (const tag of tagsOf(row)) {
        const cur = index.get(tag.key);
        if (cur) cur.count += 1;
        else index.set(tag.key, { label: tag.label, count: 1 });
      }
    }
    return index;
  }, [rows, tagsOf]);

  // 已选标签在当前行里已经不存在（换组织 / 刷新后）时自动摘掉，
  // 否则一个看不见的筛选条件会把列表悄悄筛空。
  const effectiveTags = React.useMemo(() => {
    const kept = new Set<string>();
    for (const key of activeTags) if (tagIndex.has(key)) kept.add(key);
    return kept;
  }, [activeTags, tagIndex]);
  React.useEffect(() => {
    if (searchRows && status.kind === "ready" && activeTags.size !== effectiveTags.size) {
      setActiveTags(effectiveTags);
    }
  }, [searchRows, status.kind, activeTags, effectiveTags]);

  const [usage, setUsage] = React.useState("");
  const [order, setOrder] = React.useState<"default" | "ascending" | "descending">("default");
  const sourceFilter = hideAuthorFilter ? undefined : authorOf ?? sourceOf;
  const [source, setSource] = React.useState("");
  const [state, setState] = React.useState("");
  const sources = React.useMemo(() => new Set(sourceFilter && rows.map(sourceFilter)), [rows, sourceFilter]);
  const statuses = React.useMemo(() => new Set(statusOf && rows.map(statusOf)), [rows, statusOf]);
  React.useEffect(() => {
    if (status.kind !== "ready") return;
    if (source && !sources.has(source)) setSource("");
    if (state && !statuses.has(state)) setState("");
  }, [status.kind, source, sources, state, statuses]);
  const trimmedQuery = query.trim().toLowerCase();
  const terms = React.useMemo(() => rowList && trimmedQuery
    ? trimmedQuery.normalize("NFKC").split(/\s+/u) : [], [rowList, trimmedQuery]);
  const filtered = React.useMemo(() => {
    const result = rows.filter((row) => {
      if (source && sourceFilter?.(row) !== source) return false;
      if (state && statusOf?.(row) !== state) return false;
      if (rowList) {
        if (usage && availabilityOf?.(row) !== usage) return false;
        if (terms.length) {
          const text = searchTextOf(row).toLowerCase().normalize("NFKC");
          if (!terms.every(term => text.includes(term))) return false;
        }
      } else if (trimmedQuery !== "" && !searchTextOf(row).toLowerCase().includes(trimmedQuery)) return false;
      if (effectiveTags.size === 0) return true;
      const own = new Set(tagsOf(row).map((t) => t.key));
      for (const key of effectiveTags) if (!own.has(key)) return false;
      return true;
    });
    if (rowList && order !== "default") {
      const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
      const direction = order === "ascending" ? 1 : -1;
      result.sort((a, b) => direction * collator.compare(detailTitle(a), detailTitle(b)));
    }
    return result;
  }, [rows, trimmedQuery, effectiveTags, searchTextOf, tagsOf, source, state, sourceFilter, statusOf,
    rowList, usage, availabilityOf, terms, order, locale, detailTitle]);

  const selectedRow = React.useMemo(
    () => (selectedKey === null || (rowList && status.kind !== "ready") ? null : ((rowList ? filtered : rows).find((row) => keyOf(row) === selectedKey) ?? null)),
    [rows, filtered, rowList, selectedKey, keyOf, status.kind],
  );

  const [collapsed, setCollapsed] = React.useState(false);
  const catalogRef = React.useRef<HTMLDivElement>(null);
  // The two navigation columns can collapse independently of the viewport.
  const [wide, setWide] = React.useState(false);
  React.useEffect(() => {
    const catalog = catalogRef.current;
    if (!rowList || !catalog || typeof ResizeObserver === "undefined") return;
    let previous = false;
    const update = (width: number) => {
      // Leave at least 504px for search, status columns and the name beside a 19rem detail.
      const fits = width >= 832;
      if (previous && !fits) onSelect(null);
      previous = fits;
      setWide(fits);
    };
    const observer = new ResizeObserver(([entry]) => {
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(catalog);
    return () => observer.disconnect();
  }, [rowList, onSelect]);
  const firstKey = rowList && filtered[0] !== undefined ? keyOf(filtered[0]) : null;
  React.useEffect(() => {
    // A requested entry can still be loading or hidden by local filters.
    // Never show another entry's actions in place of the requested detail.
    if (!firstKey || collapsed || selectedKey !== null || status.kind !== "ready") return;
    if (wide) onSelect(firstKey);
  }, [firstKey, collapsed, selectedKey, status.kind, onSelect, wide]);
  const selectedIndex = selectedRow ? filtered.indexOf(selectedRow) : -1;
  const queryInput = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (!rowList) return;
    const onShortcut = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.isComposing || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector('[role="dialog"],dialog[open]') ||
        (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]"))) return;
      event.preventDefault();
      if (selectedRow && !wide) onSelect(null);
      requestAnimationFrame(() => {
        queryInput.current?.focus();
        queryInput.current?.select();
      });
    };
    document.addEventListener("keydown",onShortcut);
    return () => document.removeEventListener("keydown",onShortcut);
  }, [rowList, onSelect, selectedRow, wide]);
  const detailElement = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    if (detailElement.current) detailElement.current.scrollTop = 0;
  }, [selectedKey]);
  function openDetail(key: string, focus = !wide) {
    setCollapsed(false);
    if (selectedKey !== key) onSelect(key);
    if (focus) requestAnimationFrame(() => detailElement.current?.focus());
  }
  function adjacent(index: number) {
    const row = filtered[index];
    if (row === undefined) return;
    const button = listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-entry]")[index];
    if (wide) button?.scrollIntoView?.({ block: "nearest" });
    // A focused previous/next button loses focus as soon as it becomes disabled.
    if (index === 0 || index === filtered.length - 1) {
      detailElement.current?.focus({ preventScroll: true });
    }
    onSelect(keyOf(row));
  }
  const listRef = React.useRef<HTMLDivElement>(null);
  const cardTrigger = React.useRef<HTMLElement | null>(null);
  function closeDetail() {
    const trigger = listRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"][data-entry]');
    requestAnimationFrame(() => trigger?.focus());
    setCollapsed(true);
    onSelect(null);
  }

  function focusRow(index: number) {
    const row = filtered[index];
    if (!row) return;
    const button = listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-entry]")[index];
    button?.focus();
    if (wide && !collapsed && keyOf(row) !== selectedKey) onSelect(keyOf(row));
  }
  function onRowKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.metaKey || event.altKey || event.ctrlKey) return;
    if (event.key === "Escape" && selectedRow) {
      event.preventDefault();
      closeDetail();
      return;
    }
    if (index === 0 && event.key === "ArrowUp") {
      event.preventDefault();
      queryInput.current?.focus();
      return;
    }
    if (event.key === "PageDown" || event.key === "PageUp") {
      event.preventDefault();
      const row = event.currentTarget;
      const height = row.closest("main")?.clientHeight || window.innerHeight;
      const pageSize = Math.max(1, Math.floor(height / (row.offsetHeight || 72)) - 1);
      focusRow(Math.max(0, Math.min(filtered.length - 1, index + (event.key === "PageDown" ? pageSize : -pageSize))));
      return;
    }
    const target = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1
      : event.key === "Home" ? 0 : event.key === "End" ? filtered.length - 1 : null;
    if (target !== null) {
      event.preventDefault();
      focusRow(target);
    }
  }
  const filterActive = !!source || !!state || !!usage || trimmedQuery !== "" || effectiveTags.size > 0;
  const loading = refreshing || status.kind === "loading";
  const sortLabel = t(order === "default" ? "aiCatalog.sortAZ" : order === "ascending" ? "aiCatalog.sortZA" : "aiCatalog.sortReset");
  const OrderIcon = order === "default" ? ArrowDownUp : order === "ascending" ? ArrowDownAZ : ArrowUpZA;


  const groups = new Map<string, { label: string; rows: T[] }>();
  if (groupBy) {
    for (const row of filtered) {
      const { key, label } = groupBy(row);
      const group = groups.get(key);
      if (group) group.rows.push(row);
      else groups.set(key, { label, rows: [row] });
    }
  }

  function statusBadge(label: string) {
    const positive = label === t("aiCatalog.published") || label === t("aiCatalog.stateEnabled");
    return <span className={cn("shrink-0 rounded-md px-2 py-1 text-12", positive
      ? "bg-success/10 text-success"
      : label === t("aiCatalog.newDraft") ? "bg-accent text-accent-foreground"
      : label === t("aiCatalog.pending") ? "bg-warning-tint text-warning-tint-foreground"
      : "bg-muted text-muted-foreground")}>{label}</span>;
  }

  function availability(row: T) {
    const value = availabilityOf?.(row) ?? "unavailable";
    return <span className={cn("flex shrink-0 items-center justify-center gap-1.5 text-12 max-xl:mt-1 xl:w-24",
      value === "enabled" ? "text-success" : value === "disabled" ? "text-destructive" : "text-muted-foreground")}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {t(availabilityLabels[value])}
    </span>;
  }
  const statusLabel = t(prefix.startsWith("public") ? "aiCatalog.availabilityStatus" : "aiCatalog.publicationStatus");
  function renderGrid(entries: readonly T[], testId?: string) {
    return (
      <div className={rowList ? "divide-y overflow-hidden rounded-card border bg-card" : "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 items-start"} data-testid={testId}>
        {rowList && (
          <div className="hidden items-center gap-3 rounded-t-card bg-muted/50 px-4 py-2.5 text-12 font-medium text-muted-foreground md:flex">
            <span className="flex-1">{t("aiCatalog.name")}</span>
            {sourceOf && !availabilityOf && <span className="w-1/5">{t("aiCatalog.source")}</span>}
            {statusOf && <span className="w-20 text-center">
              <span className={availabilityOf ? "hidden xl:inline" : undefined}>{statusLabel}</span>
              {availabilityOf && <span className="xl:hidden">{t("aiCatalog.entryStatus")}</span>}
            </span>}
            {availabilityOf && <span className="hidden w-24 text-center xl:block">{t("aiCatalog.availabilityStatus")}</span>}
            <span aria-hidden className="w-4" />
          </div>
        )}
        {entries.map((row, index) => {
          const key = keyOf(row);
          const card = renderCard(row);
          if (rowList) return (
            <button type="button" data-entry key={key} data-testid={cardTestId ? cardTestId(row) : `${prefix}-row-${key}`}
              aria-pressed={key === selectedKey} onClick={event => openDetail(key, !wide || event.detail === 0)}
              onKeyDown={event => onRowKey(event, index)} className="aria-pressed:bg-accent/60 aria-pressed:border-brand-ink border-l-[3px] border-transparent flex w-full items-center gap-2 px-3 py-3.5 sm:gap-3 sm:px-4 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              {card.leading}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <strong title={typeof card.title === "string" ? card.title : undefined} className="min-w-0 truncate text-14 font-semibold">{card.title}</strong>
                  {sourceOf && prefix.startsWith("org-author-") && (
                    <span className="max-w-[40%] truncate rounded bg-muted px-1.5 py-0.5 text-11 text-muted-foreground" title={sourceOf(row)}>{sourceOf(row)}</span>
                  )}
                </span>
                {card.description && <span title={typeof card.description === "string" ? card.description : undefined} className="mt-0.5 block truncate text-13 text-muted-foreground">{card.description}</span>}
              </span>
              {sourceOf && !availabilityOf && <span className="hidden w-1/5 truncate text-12 text-muted-foreground md:block">{sourceOf(row)}</span>}
              <span className="max-w-[42%] text-center xl:contents">
                {statusOf && <span className="block md:w-20">{statusBadge(statusOf(row))}</span>}
                {availabilityOf && availability(row)}
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground"/>
              {card.actions}
            </button>
          );
          return (
            <ResourceCard
              key={key}
              testId={cardTestId ? cardTestId(row) : `${prefix}-row-${key}`}
              onClick={() => {
                const focused = document.activeElement;
                cardTrigger.current = focused instanceof HTMLElement && listRef.current?.contains(focused) ? focused : null;
                onSelect(key);
              }}
              selected={key === selectedKey}
              {...(capabilityKind ? capabilityCardSpec(capabilityKind, card) : card)}
            />
          );
        })}
      </div>
    );
  }

  const refreshButton = (
    <Button size={rowList ? "icon" : "sm"} variant="outline" onClick={onRefresh} disabled={loading}
      aria-label={loading ? t("catalog.loading") : t("common.refresh")} data-testid={`${prefix}-refresh`}>
      <RefreshCw aria-hidden className={cn("size-4",loading && "animate-spin")} />
      {!rowList && (loading ? t("catalog.loading") : t("common.refresh"))}
    </Button>
  );

  return (
    <div ref={catalogRef} className={cn("flex min-w-0 flex-col gap-4", className)} data-testid={rootTestId ?? `${prefix}-catalog`}>
      {eyebrow}

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <h1 className="text-24 font-semibold tracking-tight md:text-30">{title}</h1>
            {status.kind === "ready" && (
              <span className="text-12 text-muted-foreground" aria-live={rowList ? "polite" : undefined} data-testid={`${prefix}-count`}>
                {filterActive ? t(rowList ? "aiCatalog.loadedMatches" : "catalog.filteredCount", { count: rows.length, filtered: filtered.length }) : t(rowList ? "aiCatalog.loaded" : "catalog.count", { count: rows.length })}
              </span>
            )}
          </div>
          {description && <p className={rowList && tabs ? "sr-only" : "text-13 text-muted-foreground"}>{description}</p>}
        </div>
        <div className={cn("flex max-w-full flex-wrap items-center gap-2", rowList && "max-sm:basis-full")}>
          {headerActions}
          {!rowList && refreshButton}
        </div>
      </header>

      {tabs}
      {notices}
      <div className={rowList && selectedRow && wide ? "grid items-start gap-6 grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]" : "contents"}>
      <div ref={listRef} className={rowList ? cn("min-w-0 space-y-4", selectedRow && !wide && "hidden") : "contents"}>

      <div className={rowList || cardFilters ? "flex flex-wrap items-center gap-2" : "flex flex-col gap-2 rounded-card border border-border-subtle bg-panel p-3"}>
        <label className={cn("relative flex min-w-40 flex-1 items-center", cardFilters && "max-sm:basis-full")}>
          <Search aria-hidden className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            ref={queryInput}
            type="search"
            className={rowList ? "pl-8 md:pr-10" : "pl-8"}
            placeholder={searchPlaceholder ?? t("catalog.searchPlaceholder")}
            value={query}
            aria-keyshortcuts={rowList ? "/" : undefined}
            onKeyDown={!rowList ? undefined : event => {
              if (event.nativeEvent.isComposing || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
              if (event.key === "Escape" && query) {
                event.preventDefault();
                setQuery("");
              } else if (filtered[0] !== undefined && status.kind === "ready") {
                if (event.key === "Enter") {
                  event.preventDefault();
                  openDetail(keyOf(filtered[0]), true);
                } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  focusRow(event.key === "ArrowUp" ? filtered.length - 1 : 0);
                }
              }
            }}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t("catalog.search", { title })}
            data-testid={`${prefix}-search`}
          />
          {rowList && !query && <kbd aria-hidden className="pointer-events-none absolute right-2.5 hidden rounded border px-1.5 text-12 text-muted-foreground md:block">/</kbd>}
        </label>
        <div className={rowList ? "order-last flex min-w-0 basis-full flex-wrap items-center gap-2 sm:contents" : "contents"}>
        {(rowList || cardFilters) && (["status", "source"] as const).map(filter => {
          const isStatus = filter === "status";
          const getValue = isStatus ? statusOf : sourceFilter;
          if (!getValue) return null;
          const options = isStatus ? statuses : sources;
          const value = isStatus ? state : source;
          if (!options.size && !value) return null;
          const placeholder = isStatus ? cardFilters?.status ?? t("aiCatalog.statuses") : cardFilters?.source ?? t(authorOf ? "aiCatalog.allAuthors" : "aiCatalog.sources");
          return <select data-testid={`${prefix}-${filter}`} key={filter} className={cn("h-9 min-w-0 max-w-full rounded-control border bg-background px-3 text-13 max-sm:flex-1", rowList && "max-sm:min-w-20 max-sm:px-1")}
            aria-label={cardFilters || authorOf ? placeholder : isStatus ? statusLabel : t("aiCatalog.source")}
            value={value} onChange={e => (isStatus ? setState : setSource)(e.target.value)}>
            <option value="">{placeholder}</option>
            {[...options].map(label => <option key={label}>{label}</option>)}
          </select>;
        })}
        {rowList && availabilityOf && rows.length > 0 && (
          <select data-testid={`${prefix}-availability`} aria-label={t("aiCatalog.availabilityStatus")}
            className="h-9 min-w-0 max-w-full rounded-control border bg-background px-3 text-13 max-sm:min-w-20 max-sm:flex-1 max-sm:px-1"
            value={usage} onChange={event => setUsage(event.target.value)}>
            <option value="">{t("aiCatalog.anyAvailability")}</option>
            {Object.entries(availabilityLabels).map(([value, label]) =>
              value === "not-enabled" && !prefix.startsWith("org-author-") ? null :
                <option key={value} value={value}>{t(label)}</option>
            )}
          </select>
        )}
        </div>
        {rowList && rows.length > 1 && (
          <Button size="icon" variant={order === "default" ? "outline" : "secondary"}
            aria-label={sortLabel} title={sortLabel}
            onClick={() => setOrder(order === "default" ? "ascending" : order === "ascending" ? "descending" : "default")}>
            <OrderIcon className="size-4" aria-hidden />
          </Button>
        )}
        {rowList && refreshButton}
        {(rowList || cardFilters) && filterActive && (
          <Button variant="ghost" className={rowList ? "max-sm:h-9 max-sm:px-1.5" : undefined} onClick={() => {
            setQuery("");
            setSource("");
            setState("");
            setUsage("");
            setActiveTags(new Set());
            if (rowList) queryInput.current?.focus();
          }}>
            {t("aiCatalog.clearFilters")}
          </Button>
        )}
        {tagIndex.size > 0 && (
          <div className="min-w-0 basis-full" data-testid={`${prefix}-tag-filters`}>
            <TagFilterBar
              tags={[...tagIndex.entries()].map(([key, { label, count }]) => ({ tag: key, label, count }))}
              selected={[...effectiveTags]}
              onChange={(next) => setActiveTags(new Set(next))}
              prefix={prefix}
              business={title}
              match="all"
            />
          </div>
        )}
      </div>

      {status.kind === "loading" && (
        <div
          data-testid={`${prefix}-loading`}
          className="rounded-card border border-dashed border-border py-10 text-center text-12 text-muted-foreground"
        >
          {t("catalog.reading", { title })}
        </div>
      )}

      {status.kind === "error" && (
        <div
          className="flex flex-col items-start gap-3 rounded-card border border-destructive/30 bg-destructive/5 p-4"
          role="alert"
        >
          <p data-testid={`${prefix}-error`} className="text-12 text-destructive">
            {t("catalog.failed", { title, message: status.message })}
          </p>
          <Button size="sm" variant="outline" onClick={onRefresh} data-testid={`${prefix}-retry`}>
            {t("adminCommon.retry")}
          </Button>
        </div>
      )}

      {status.kind === "ready" && rows.length === 0 && (
        <div
          data-testid={`${prefix}-empty`}
          className="rounded-card border border-dashed border-border py-10 text-center text-12 text-muted-foreground"
        >
          {emptyState}
        </div>
      )}

      {status.kind === "ready" && rows.length > 0 && filtered.length === 0 && (
        // 筛空 ≠ 组织里没有——用不同的空态文案，别让人以为要去新建一个。
        <div
          data-testid={`${prefix}-no-match`}
          className="flex flex-col gap-1 rounded-card border border-dashed border-border p-6"
        >
          <p className="text-13 font-medium">{rowList ? t("aiCatalog.noMatch") : t("catalog.noMatch", { title })}</p>
          {!rowList && <p className="text-11 text-muted-foreground">{t("catalog.clearHint", { count: rows.length })}</p>}
        </div>
      )}

      {status.kind === "ready" && filtered.length > 0 && (
        groupBy ? (
          <div className="space-y-6" data-testid={`${prefix}-list`}>
            {[...groups].map(([key, group]) => (
              <section key={key} aria-label={group.label} className="space-y-3">
                <h2 className="text-16 font-semibold">{group.label}</h2>
                {renderGrid(group.rows)}
              </section>
            ))}
          </div>
        ) : renderGrid(filtered, `${prefix}-list`)
      )}

      {(!selectedRow || wide) && listFooter}
      </div>
      {rowList && selectedRow && <aside ref={detailElement} tabIndex={-1} data-testid={detailTestId ?? `${prefix}-detail`} aria-label={detailTitle(selectedRow)} onKeyDown={event => {
        if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing &&
          !(event.target instanceof Element && event.target.closest("select,input,textarea,[contenteditable]"))) closeDetail();
      }} className={cn("min-w-0 break-words rounded-card border bg-card p-4 focus-visible:ring-2 focus-visible:ring-ring",
        wide && "sticky top-4 max-h-[calc(100dvh-6rem)] overflow-y-auto p-5")}>
        <div className={cn("mb-4 flex items-center gap-1 border-b pb-3",
          wide && "sticky -top-5 z-10 -mx-5 -mt-5 bg-card px-5 pt-5")}>
          <span className="flex-1 text-13 font-semibold">{t("aiCatalog.entry")}</span>
          <span aria-live="polite" className="text-12 tabular-nums text-muted-foreground">{selectedIndex + 1} / {filtered.length}</span>
          <Button size="icon" variant="ghost" aria-label={t("aiCatalog.previous")} disabled={selectedIndex <= 0} onClick={() => adjacent(selectedIndex-1)}><ChevronUp aria-hidden className="size-4"/></Button>
          <Button size="icon" variant="ghost" aria-label={t("aiCatalog.next")} disabled={selectedIndex >= filtered.length-1} onClick={() => adjacent(selectedIndex+1)}><ChevronDown aria-hidden className="size-4"/></Button>
          <Button variant="ghost" size="icon" aria-label={t("aiCatalog.closeDetail")} onClick={closeDetail}><X aria-hidden className="size-4"/></Button>
        </div>
        <div className="mb-4 flex items-center gap-3">
          {renderCard(selectedRow).leading}
          <h2 className="min-w-0 flex-1 break-words text-18 font-semibold">{detailTitle(selectedRow)}</h2>
        </div>
        {sourceOf && <p className="mb-4 border-b pb-4 text-12 text-muted-foreground">{t("aiCatalog.source")} · {sourceOf(selectedRow)}{authorOf && <span className="ml-4">{t("aiCatalog.author")} · {authorOf(selectedRow)}</span>}</p>}
        {renderDetail(selectedRow)}
      </aside>}
      {!rowList && selectedRow !== null && (
        <AdminDrawer
          returnFocusRef={cardTrigger}
          testid={detailTestId ?? `${prefix}-detail`}
          title={detailTitle(selectedRow)}
          subtitle={detailSubtitle?.(selectedRow)}
          width={detailWidth}
          onClose={() => onSelect(null)}
          footer={detailFooter?.(selectedRow)}
        >
          {renderDetail(selectedRow)}
          {capabilityKind ? renderCard(selectedRow).actions : null}
        </AdminDrawer>
      )}

      </div>
      {children}
    </div>
  );
}

/**
 * 契约里的中文枚举值 → 进 testid 的英文 slug。中文直接拼进 `data-testid` 断言起来不稳
 * （转义 / 输入法都麻烦，同 `skill-catalog-live.tsx` 从前的 `TagFilterChip.slug`）。
 * 没收录的值退化成码位串，仍然唯一、仍然是 ASCII——只是不好读，收录进来就好。
 */
const TAG_SLUGS: Readonly<Record<string, string>> = {
  // 可见范围 / 授权范围
  "org-wide": "org-wide", "team-only": "team-only",
  "全组织可用": "org-wide", "仅某组": "team-only",
  "全体成员": "all-members", "仅某团队": "team", "仅项目负责人": "lead", "需人工确认每次": "confirm-each", "未开放": "closed",
  // 状态类
  "草稿": "draft", "待审核": "pending-review", "被退回": "rejected", "已启用": "enabled", "已停用": "disabled",
  "运行中": "running", "待测试": "untested", "依赖失败": "dependency-failed",
  "待安全评审": "pending-security-review", "已放行": "cleared", "维持隔离": "isolated", "有条件放行": "conditional", "已到期待复核": "expired",
  "已连接": "connected", "限流中": "throttled", "已隔离": "quarantined", "不可达": "unreachable", "凭据失效": "auth-invalid",
  // 来源 / 种类
  "自建": "self-built", "晋升生成": "promoted", "CC": "cc",
  "closed-api": "closed-api", "self-hosted": "self-hosted",
  "内网": "intranet", "外网": "internet",
};

export function tagSlug(value: string): string {
  // `String()`：契约之外的脏数据（测试夹具少字段、后端漂移）不该让整个目录白屏。
  const text = String(value ?? "");
  const known = TAG_SLUGS[text];
  if (known) return known;
  if (/^[a-z0-9-]+$/i.test(text)) return text.toLowerCase();
  return `t-${[...text].map((c) => c.codePointAt(0)!.toString(16)).join("-")}`;
}

/** 大多数标签就是「枚举值本身当 label」：一行造出来。 */
export function tagOf(value: string, label: string = value): CatalogTag {
  return { key: tagSlug(value), label };
}

/** 卡片里的动作区：阻止冒泡，点按钮不顺带打开面板。 */
/** 目录卡片的内容规格（`ResourceCard` 的一个子集）。 */
export type EntityCardSpec = Pick<
  React.ComponentProps<typeof ResourceCard>,
  "title" | "titleTestId" | "subtitle" | "badges" | "description" | "tags" | "meta" | "children" | "actions" | "leading"
>;

export function CardActions({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      data-card-stop
      className={cn("flex flex-wrap items-center gap-1.5", className)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

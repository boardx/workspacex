"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { Plus, Search, ArrowDownWideNarrow, ArrowUpNarrowWide, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WorkflowActionButton } from "@/components/research-studio/research-workflow-actions";
import { Input } from "@/components/ui/input";
import { TagFilterBar } from "@/components/ui/tag-filter-bar";
import { searchPlaceholder } from "@/lib/tag-utils";
import { ResourceCard, ResourceCardTags, ResourcePageHeader } from "@/components/ui/resource-card";

export type HistorySort = "recent" | "oldest";

export function StudioHistoryHeader({ business, title, description, count, createTestId, countTestId, onCreate }: {
  business: string; title?: string; description: string; count?: number; createTestId: string; countTestId?: string; onCreate: React.MouseEventHandler<HTMLButtonElement>;
}) {
  const { t } = useI18n();
  return <ResourcePageHeader
    title={title ?? t("studio.history.title", { business })}
    description={description}
    meta={count !== undefined ? <span data-testid={countTestId}>{count}</span> : undefined}
    action={<WorkflowActionButton type="button" variant="primary" data-testid={createTestId} onClick={onCreate}>
      <Plus className="size-4" aria-hidden />{t("studio.history.create", { business })}
    </WorkflowActionButton>}
  />;
}

/**
 * 历史列表（研究 / 访谈 / 录音）的筛选条。标签筛选走共享 `TagFilterBar`（默认多选、命中任一）；
 * 只有后端只认一个标签的页面（录音）传 `tagMode="single"`。searchOptions 允许按业务指定可搜索字段和清空按钮。
 */
export function StudioHistoryFilters({ business, prefix, tags, selectedTags, onTagsChange, tagMode = "multi", query, onQueryChange, sort, onSortChange, searchFirst = false, searchOptions }: {
  business: string; prefix: string; tags: readonly string[]; selectedTags: readonly string[]; onTagsChange: (tags: readonly string[]) => void; tagMode?: "single" | "multi";
  query: string; onQueryChange: (value: string) => void; sort: HistorySort; onSortChange: (sort: HistorySort) => void;
  searchFirst?: boolean;
  searchOptions?: { placeholder: string; clearLabel: string };
}) {
  const { t, locale } = useI18n();
  const [composing, setComposing] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const SortIcon = sort === "recent" ? ArrowDownWideNarrow : ArrowUpNarrowWide;
  const sortLabel = t(sort === "recent" ? "studio.history.recent" : "studio.history.oldest");
  return <div className={searchFirst ? "flex flex-col gap-4" : "flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"}>
    <div className={searchFirst ? "order-2" : "min-w-0"}><TagFilterBar tags={tags.map(tag => ({ tag }))} selected={selectedTags} onChange={onTagsChange} prefix={prefix} business={business} mode={tagMode} /></div>
    <div className={searchFirst ? "order-1 flex w-full flex-col gap-2 sm:flex-row" : searchOptions ? "flex min-w-0 gap-2 lg:shrink-0" : "flex shrink-0 flex-col gap-2 sm:flex-row"}>
      <div className={searchFirst ? "relative min-w-0 flex-1" : searchOptions ? "relative min-w-0 flex-1 lg:w-64 lg:flex-none" : "relative min-w-0 sm:w-64"}>
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input ref={inputRef} aria-label={t("studio.history.search", { business })} data-testid={`${prefix}-search`}
          maxLength={100} value={composing ?? query}
          onCompositionStart={event => { if (searchOptions) setComposing(event.currentTarget.value); }}
          onCompositionEnd={event => {
            if (!searchOptions) return;
            setComposing(null);
            onQueryChange(event.currentTarget.value);
          }}
          onChange={event => composing === null ? onQueryChange(event.target.value) : setComposing(event.target.value)}
          onKeyDown={event => {
            if (!searchOptions || event.key !== "Escape" || event.nativeEvent.isComposing || composing !== null || !query) return;
            event.preventDefault();
            event.stopPropagation();
            onQueryChange("");
          }}
          placeholder={searchOptions?.placeholder ?? searchPlaceholder(business, locale)}
          className={searchFirst ? "h-12 pl-10 text-base" : searchOptions ? "h-9 px-9" : "h-9 pl-9"} />
        {searchOptions && query && composing === null && <Button type="button" variant="ghost" size="icon"
          className="absolute right-0 top-1/2 size-9 -translate-y-1/2" aria-label={searchOptions.clearLabel}
          onClick={() => { onQueryChange(""); inputRef.current?.focus(); }}>
          <X className="size-4" aria-hidden />
        </Button>}
      </div>
      <Button variant="outline" className={searchFirst ? "h-12" : "h-9"} data-testid={`${prefix}-sort`} onClick={() => onSortChange(sort === "recent" ? "oldest" : "recent")} aria-label={t("studio.history.sort", { sort: sortLabel })}><SortIcon className="size-4" aria-hidden />{sortLabel}</Button>
    </div>
  </div>;
}

/**
 * 历史列表（研究 / 访谈 / 录音）的卡片——2026-09-30 起是标准 `ResourceCard` 的一层薄封装
 * （人类要求所有卡片统一成标准项目卡片版式）：状态徽标与「⋯」管理菜单在标题右侧，
 * 主按钮在底部，版式只在 `components/ui/resource-card.tsx` 一处定义。
 */
export function StudioHistoryCard({ testId, title, status, description, tags, metadata, primaryAction, management, children }: {
  testId: string; title: string; status: React.ReactNode; description: React.ReactNode; tags: readonly string[];
  metadata: React.ReactNode; primaryAction: React.ReactNode; management: React.ReactNode; children?: React.ReactNode;
}) {
  return <ResourceCard testId={testId} title={<span title={title}>{title}</span>} badges={status} menu={management}
    description={description} tags={<ResourceCardTags tags={tags} />} meta={metadata} actions={primaryAction}>{children}</ResourceCard>;
}

export function StudioHistoryCreateCard({ business, testId, onCreate }: { business: string; testId: string; onCreate: () => void }) {
  const { t } = useI18n();
  return <Button type="button" variant="outline" data-testid={testId} onClick={onCreate} className="h-auto min-h-64 flex-col gap-3 border-dashed p-6"><Plus aria-hidden className="size-6 text-muted-foreground" /><span className="text-13 font-semibold">{t("studio.history.create", { business })}</span></Button>;
}

"use client";

import {
  skillCatalogDescription,
  skillCatalogTitle,
  skillStatusLabel,
} from "@/lib/skill-catalog-copy";
import * as React from "react";
import type { Locale } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowUpRight, Ban, Globe, Pencil, Rocket } from "lucide-react";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import {
  listCapabilities,
  type CapabilityKind,
  type CapabilityListing,
  type MutateCapabilityResult,
} from "@/lib/live-capabilities";
import {
  listAgents,
  selfPublishAgent,
  setAgentRoleLabel,
  type AgentListRow,
} from "@/lib/agent-definition";
import {
  CapabilityCreatePanel,
  CapabilityDisableDialog,
  CapabilityEditForm,
  describeMutateError,
  type MutateContext,
} from "./capability-mutate";
import { SkillStarterImportPanel } from "./skill-starter-import-panel";
import { SkillUrlImportPanel } from "./skill-url-import-panel";
import { EntityCatalog, CardActions, tagOf, type CatalogTag, type EntityCardSpec } from "./entity-catalog";
import { KV } from "./panel";

type CatalogKind = Extract<CapabilityKind, "agent" | "skill">;
type LoadState =
  | { readonly sourceKey: string; readonly status: "loading" }
  | { readonly sourceKey: string; readonly status: "error"; readonly message: string }
  | { readonly sourceKey: string; readonly status: "ready"; readonly rows: readonly CapabilityListing[] };

/**
 * F55「可执行 agent 定义」（`GET /agents`，#1915）与 F15「目录条目」（`GET /capabilities`）
 * 是两张表、两条契约操作（见 `agent-definition-list-panel.tsx` 旧头注）。2026-09-02
 * 简化后它们**在同一个卡片网格里**各是一种卡片，靠标签「目录条目 / 可执行」区分——
 * 不再各摆一个列表。这个读取只在 `kind === "agent"` 时发起。
 */
type DefinitionState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string }
  | { readonly status: "ready"; readonly rows: readonly AgentListRow[] };

type CatalogItem =
  | { readonly kind: "listing"; readonly key: string; readonly listing: CapabilityListing }
  | { readonly kind: "definition"; readonly key: string; readonly def: AgentListRow };

const COPY: Record<CatalogKind, { label: string; titleKey: "bilingualR13R14.capCatalog.agentTitle" | "bilingualR13R14.capCatalog.skillTitle"; singular: string }> = {
  agent: { label: "Agent", titleKey: "bilingualR13R14.capCatalog.agentTitle", singular: "Agent" },
  skill: { label: "Skill", titleKey: "bilingualR13R14.capCatalog.skillTitle", singular: "Skill" },
};

function scopeLabel(scope: "org-wide" | "team-only", locale: Locale = "zh-CN"): string {
  return scope === "org-wide"
    ? translate(locale, "bilingualR13R14.capCatalog.scopeOrgWide")
    : translate(locale, "bilingualR13R14.capCatalog.scopeTeamOnly");
}

function definitionVisibilityLabel(visibility: string, locale: Locale = "zh-CN"): string {
  if (visibility === "全组织可用") return translate(locale, "bilingualR13R14.capCatalog.visOrgWideAlt");
  if (visibility === "仅某团队") return translate(locale, "bilingualR13R14.capCatalog.visTeamAlt");
  if (visibility === "组织可见") return translate(locale, "bilingualR13R14.skill.live.visibilityOrgWide");
  if (visibility === "仅本团队") return translate(locale, "bilingualR13R14.skill.live.visibilityTeamOnly");
  return visibility;
}

function definitionPublishStateLabel(publishState: string, locale: Locale = "zh-CN"): string {
  if (publishState === "运行中") return translate(locale, "bilingualR13R14.capCatalog.pubRunning");
  if (publishState === "草稿") return translate(locale, "bilingualR13R14.capCatalog.pubDraft");
  return skillStatusLabel(publishState, locale);
}

/**
 * 正式 Agent / Skill 面：它只画 `CapabilityListing` 有出处的字段。
 * 没有版本、挂载、调用量或运行状态，也没有 AgentRun 入口。
 *
 * #458 起，管理员多了新增 / 更新 / 停用三个入口，全部打到 `POST /capabilities/mutate`。
 * ⚠ 入口按缓存的 `orgRole` 挂载，那只是**降噪**；真正的拒绝在服务端，
 *   见 `capability-mutate.tsx` 头部与 `apps/api/tests/kernel/capability-mutate-authorization.test.ts`。
 *
 * 2026-09-02（人类原话：「简化…为一个卡片的列表，通过一个侧边面板来展示当前的实体的
 * 内容，可以增加删除修改，并通过 tag 来过滤和搜索」）：布局收敛到 `EntityCatalog`
 * （参照画布模板库）——分页、卡片/列表切换、常驻展开的新增表单都撤了：
 *   · 搜索 + 标签筛选替代分页（纯前端本地过滤）；
 *   · 点卡片打开右侧面板：看字段、就地改名称/可见范围、停用；「编辑」链接仍指向
 *     独立编辑页（人类 2026-08-17 裁决，skill 的文件树/代码编辑器只在那里）；
 *   · 新增表单收进弹窗（`CapabilityCreatePanel`），触发按钮挂在头部。
 * 契约层一字未动：读仍是 `listCapabilities`，写仍只有 `mutateCapability` 一条出口。
 */
export function CapabilityCatalogScreen({
  kind,
  headerActions,
  definitionsRefreshKey = 0,
}: {
  kind: CatalogKind;
  /** 头部额外动作（`agent-screen.tsx` 挂「新建 / 导入 Agent」）。 */
  headerActions?: React.ReactNode;
  /** 变化即重新拉取 F55 定义列表（新建 / 发布成功后由外层递增）。只对 `kind="agent"` 有意义。 */
  definitionsRefreshKey?: number;
}) {
  const { session, identity } = useSession();
  const { locale, t } = useI18n();
  const localeRef = React.useRef(locale);
  localeRef.current = locale;
  if (!session) throw new Error("CapabilityCatalogScreen requires an authenticated session");
  const orgId = session.currentOrgId;
  /**
   * 人类实测反馈（2026-08-30）：编辑页的「返回」此前写死回 `CapabilityEditPage` 自己
   * 猜的默认目的地，与「真的是从这个屏点进去的」是两回事——见 `capability-edit-page
   * .tsx` 里 `CATALOG_HREF` 头注的完整说法。这里把**当前这个屏自己的 URL**（含
   * `?screen=catalog` 这类查询参数）编码进 `?from=`，「编辑」链接带着它一起跳转。
   */
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const currentUrl = query === "" ? pathname : `${pathname}?${query}`;
  const editHrefFor = (id: string): string =>
    `${pathname.startsWith("/org-admin/") ? "/org-admin" : "/platform-admin"}/${kind}/${id}?from=${encodeURIComponent(currentUrl)}`;
  const copy = COPY[kind];
  const title = t(copy.titleKey);
  const sourceKey = `${orgId}:${kind}`;
  const prefix = `admin-${kind}`;
  const generation = React.useRef(0);
  const currentSourceKey = React.useRef(sourceKey);
  currentSourceKey.current = sourceKey;
  const [state, setState] = React.useState<LoadState>({ sourceKey, status: "loading" });
  const [definitions, setDefinitions] = React.useState<DefinitionState>({ status: "idle" });
  const [selectedKey, setSelectedKey] = React.useState<string | null>(null);
  const [disablingId, setDisablingId] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [mutateError, setMutateError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    // A completion from a panel belonging to the previous organization must not become
    // the newest generation and suppress the current organization's real request.
    if (currentSourceKey.current !== sourceKey) return false;
    const request = ++generation.current;
    setState({ sourceKey, status: "loading" });
    try {
      const rows = await listCapabilities(orgId, kind);
      if (request !== generation.current || currentSourceKey.current !== sourceKey) return false;
      setState({ sourceKey, status: "ready", rows });
      return true;
    } catch (error) {
      if (request !== generation.current || currentSourceKey.current !== sourceKey) return false;
      setState({ sourceKey, status: "error", message: describeError(error, localeRef.current) });
      return false;
    }
  }, [kind, orgId, sourceKey]);

  const definitionGeneration = React.useRef(0);
  const loadDefinitions = React.useCallback(async () => {
    if (kind !== "agent") return;
    const request = ++definitionGeneration.current;
    setDefinitions({ status: "loading" });
    try {
      const rows = await listAgents();
      if (request !== definitionGeneration.current) return;
      setDefinitions({ status: "ready", rows });
    } catch (error) {
      if (request !== definitionGeneration.current) return;
      setDefinitions({ status: "error", message: describeError(error, localeRef.current) });
    }
  }, [kind]);

  React.useEffect(() => {
    // 换组织 = 上一组织的写入口状态全部作废，包括那条「N 个调用被中断」的提示：
    // 它说的是另一个组织发生过的事，留在屏幕上就是一句张冠李戴的事实。
    setDisablingId(null);
    setSelectedKey(null);
    setNotice(null);
    setMutateError(null);
    void load();
    return () => {
      generation.current += 1;
    };
  }, [load, definitionsRefreshKey]);

  React.useEffect(() => {
    void loadDefinitions();
    return () => {
      definitionGeneration.current += 1;
    };
  }, [loadDefinitions, definitionsRefreshKey, orgId]);

  // 只有管理员挂载写入口——**降噪，不是权限**。裁决在服务端，见文件头。
  const canMutate = identity?.orgRole === "admin";

  const ctx: MutateContext = {
    orgId,
    kind,
    prefix,
    singular: copy.singular,
    async onMutated(result: MutateCapabilityResult) {
      setMutateError(null);
      setNotice(describeResult(result, locale));
      return load();
    },
  };

  // Effects run after paint. A source mismatch must therefore fail closed during render itself;
  // otherwise a newly selected organization can briefly inherit the previous organization's rows.
  const visibleState: LoadState = React.useMemo(
    () => (state.sourceKey === sourceKey ? state : { sourceKey, status: "loading" }),
    [state, sourceKey],
  );
  const listings = React.useMemo(
    () => (visibleState.status === "ready" ? visibleState.rows : []),
    [visibleState],
  );
  const definitionRows = React.useMemo(
    () => (definitions.status === "ready" ? definitions.rows : []),
    [definitions],
  );
  const items = React.useMemo<readonly CatalogItem[]>(
    () => [
      ...listings.map((listing): CatalogItem => ({ kind: "listing", key: listing.id, listing })),
      ...definitionRows.map((def): CatalogItem => ({ kind: "definition", key: `def:${def.agentId}`, def })),
    ],
    [listings, definitionRows],
  );
  // 从**当前这批 rows** 里找，而不是把点击时的那一份存进 state：
  // 后者会在刷新之后继续指着一条服务端已经改掉的记录。
  const disablingRow = listings.find((r) => r.id === disablingId) ?? null;

  const tagsOf = React.useCallback((item: CatalogItem): readonly CatalogTag[] => {
    if (item.kind === "listing") {
      const r = item.listing;
      return [
        ...(kind === "agent" ? [{ key: "listing", label: translate(locale, "bilingualR13R14.capCatalog.listingTag") }] : []),
        tagOf(r.scope, scopeLabel(r.scope, locale)),
        r.enabled
          ? tagOf("已启用", skillStatusLabel("已启用", locale))
          : tagOf("已停用", skillStatusLabel("已停用", locale)),
      ];
    }
    const d = item.def;
    return [
      { key: "executable", label: translate(locale, "bilingualR13R14.capCatalog.executableTag") },
      tagOf(d.visibility, definitionVisibilityLabel(d.visibility, locale)),
      tagOf(d.publishState, definitionPublishStateLabel(d.publishState, locale)),
    ];
  }, [kind, locale]);

  const searchTextOf = React.useCallback((item: CatalogItem): string => {
    if (item.kind === "listing") {
      const r = item.listing;
      return [r.name, r.id, r.endpoint, r.disabledReason, r.kind === "skill" ? skillCatalogTitle(r.name, r.workSkillId, locale) : null,
        r.kind === "skill" ? skillCatalogDescription(r.workSkillId, r.taskDescription, locale) : null].join(" ");
    }
    const d = item.def;
    return [d.name, d.agentId, d.initials, d.role, d.roleLabel].join(" ");
  }, [locale]);

  function openDisable(row: CapabilityListing) {
    setNotice(null);
    setMutateError(null);
    setSelectedKey(row.id);
    setDisablingId(row.id);
  }

  return (
    <EntityCatalog<CatalogItem>
      prefix={prefix}
      rootTestId={`${prefix}-catalog`}
      title={title}
      description={t("aiCatalog.organizationIntro")}
      eyebrow={
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
          {/* 2026-09-02 第二次裁决：AI 能力归平台后台——页头与 `admin-header.tsx` 的
              `hideOrgIdentity` 分支同形：平台标记 + 模块徽标，不再挂「组织：xxx / 组织 ID」
              身份卡（数据读取仍按当前组织走 RLS，只是呈现上这不是一项组织级配置）。 */}
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-inverse text-inverse-foreground">
            <Globe aria-hidden className="h-4 w-4" />
          </span>
          <span className="text-14 font-semibold" data-testid={`${prefix}-platform-label`}>{t("bilingualR13R14.capCatalog.platformOps")}</span>
          <Badge tone="outline">{copy.label}</Badge>
        </div>
      }
      headerActions={
        canMutate ? (
          <>
            {headerActions}
            {kind !== "skill" ? <CapabilityCreatePanel key={`${sourceKey}:create`} ctx={ctx} /> : null}
          </>
        ) : headerActions
      }
      notices={
        <>
          {kind === "skill" && canMutate ? <SkillStarterImportPanel key={sourceKey} onImported={load} /> : null}
          {/*
            ⚠ key 与上面那块必须不同——两个兄弟节点用同一个 key 时 React 会把它们
            当成同一个位置的同一个东西，换组织时上面那块就不再重挂载，上一组织填了
            一半的输入会留在新组织的界面上（`skill-starter-import.test.tsx` 当场红过）。
          */}
          {kind === "skill" && canMutate ? <SkillUrlImportPanel key={`${sourceKey}:url-import`} onImported={load} /> : null}
          {/*
           * ⚠ 2026-09-03 补——`CapabilityCreatePanel` 对 `kind === "skill"` 就是 #1745
           * 描述的同一个陷阱，且比 agent 那边更彻底：`POST /capabilities/mutate` 的
           * `op: "add"` 只 INSERT 一行 `capability_listings`（`mutate-capability.ts`
           * `op === "add"` 分支），从不写 `skills`/`skill_versions`——建出来的这一行
           * 在目录里看起来和真实导入的 skill 一模一样、能被挂载（`enabled=true` 就够），
           * 但没有任何源码文件：打开「编辑源码」会撞上 `getAssetDirectory` 404
           * （见 `ag-screens.tsx` 的 `liveError` 分支），挂进 chat 执行会
           * `SKILL_VERSION_UNAVAILABLE`。
           *
           * skill 没有像 agent 那样"运维手动登记"的合法用途：模型 B 的声明式创建路径
           * 已经冻结（`POST /skills` 恒 `410 SKILL_DRAFT_WRITE_PATH_FROZEN`，
           * `skill.controller.ts`），一个 skill 要有真实可执行的内容，今天只有上面
           * 已经挂着的两条路径——`SkillStarterImportPanel`/`SkillUrlImportPanel`。
           * 二者都已经在写 `capability_listings` 的同一事务里把 `skills`/`skill_versions`
           * 也建出来，没有留下"先建目录条目、内容以后再补"这种中间态需要
           * `CapabilityCreatePanel` 来补。按本仓「宁可显式禁用并说明，不放一个点了没反应/
           * 报假错的按钮」的纪律，对 skill 直接不挂载这个入口（见上面 `headerActions`
           * 的 `kind !== "skill"` 判据），这里只留一句说明去哪里新建。
           */}
          {kind === "skill" && canMutate ? (
            <p
              className="text-12 text-muted-foreground"
              data-testid={`${prefix}-create-skill-hidden-note`}
            >
              {t("bilingualR13R14.capCatalog.skillCreateNote")}
            </p>
          ) : null}
          {definitions.status === "error" ? (
            <p data-testid={`${prefix}-definition-list-error`} className="text-12 text-destructive">
              {t("bilingualR13R14.capCatalog.defReadError", { message: definitions.message })}
            </p>
          ) : null}
          {notice ? (
            <p data-testid={`${prefix}-mutate-notice`} className="text-12 text-muted-foreground">
              {notice}
            </p>
          ) : null}
          {mutateError ? (
            <p data-testid={`${prefix}-mutate-error`} className="text-12 text-destructive">
              {t("bilingualR13R14.capCatalog.actionFailed", { message: mutateError })}
            </p>
          ) : null}
        </>
      }
      status={
        visibleState.status === "ready"
          ? { kind: "ready" }
          : visibleState.status === "error"
            ? { kind: "error", message: visibleState.message }
            : { kind: "loading" }
      }
      rows={items}
      keyOf={(item) => item.key}
      searchTextOf={searchTextOf}
      tagsOf={tagsOf}
      cardTestId={(item) => (item.kind === "listing" ? `${prefix}-row-${item.listing.id}` : `${prefix}-definition-${item.def.agentId}`)}
      renderCard={(item) =>
        item.kind === "listing"
          ? listingCardSpec({
              row: item.listing,
              prefix,
              editHref: editHrefFor(item.listing.id),
              canMutate,
              locale,
              onDisable: () => openDisable(item.listing),
            })
          : definitionCardSpec(item.def, prefix, locale)
      }
      onRefresh={() => {
        void load();
        void loadDefinitions();
      }}
      emptyState={t("bilingualR13R14.capCatalog.empty", { label: copy.label })}
      searchPlaceholder={t("bilingualR13R14.capCatalog.searchPlaceholder", { label: copy.label })}
      selectedKey={selectedKey}
      onSelect={(key) => {
        setSelectedKey(key);
        if (key === null) setDisablingId(null);
      }}
      detailTitle={(item) => item.kind === "listing"
        ? item.listing.kind === "skill" ? skillCatalogTitle(item.listing.name, item.listing.workSkillId, locale) : item.listing.name
        : item.def.name}
      detailSubtitle={(item) => (item.kind === "listing"
        ? t("bilingualR13R14.capCatalog.listingSubtitle", { id: item.listing.id })
        : t("bilingualR13R14.capCatalog.definitionSubtitle", { id: item.def.agentId }))}
      renderDetail={(item) =>
        item.kind === "listing" ? (
          <ListingDetail
            row={item.listing}
            ctx={ctx}
            canMutate={canMutate}
            editHref={editHrefFor(item.listing.id)}
            disabling={disablingRow?.id === item.listing.id ? disablingRow : null}
            onRequestDisable={() => openDisable(item.listing)}
            onCancelDisable={() => setDisablingId(null)}
            onDisableFailed={(message) => {
              setNotice(null);
              setMutateError(message);
            }}
            onClose={() => setSelectedKey(null)}
          />
        ) : (
          <DefinitionDetail
            row={item.def}
            prefix={prefix}
            canMutate={canMutate}
            onChanged={(message) => {
              setMutateError(null);
              setNotice(message);
              void loadDefinitions();
            }}
          />
        )
      }
    />
  );
}

/* ───────────────────────── 卡片 ───────────────────────── */

function listingCardSpec({
  row, prefix, editHref, canMutate, locale, onDisable,
}: {
  row: CapabilityListing;
  prefix: string;
  /** 已经带了 `?from=<这个屏当前的 URL>`——见 `CapabilityCatalogScreen` 里的 `editHrefFor`。 */
  editHref: string;
  canMutate: boolean;
  locale: Locale;
  onDisable(): void;
}): EntityCardSpec {
  return {
    title: row.kind === "skill" ? skillCatalogTitle(row.name, row.workSkillId, locale) : row.name,
    subtitle: row.kind === "agent" ? "Agent" : undefined,
    description: row.kind === "skill" ? skillCatalogDescription(row.workSkillId, row.taskDescription, locale) : undefined,
    badges: (
      <>
        <Badge tone="outline">{scopeLabel(row.scope, locale)}</Badge>
        <Badge tone={row.enabled ? "primary" : "outline"}>
          {row.enabled ? skillStatusLabel("已启用", locale) : skillStatusLabel("已停用", locale)}
        </Badge>
      </>
    ),
    children: (
      <>
        {!row.enabled && row.disabledReason ? (
          <span className="text-11 text-muted-foreground">{row.disabledReason}</span>
        ) : null}
        {row.endpoint ? <span className="truncate font-mono text-10 text-muted-foreground">{row.endpoint}</span> : null}
      </>
    ),
    actions: canMutate ? (
      <CardActions>
        <Button asChild size="sm" variant="outline" data-testid={`${prefix}-row-${row.id}-edit`}>
          <Link href={editHref}>
            <Pencil aria-hidden className="h-3 w-3" />
            {translate(locale, "bilingualR13R14.capCatalog.edit")}
          </Link>
        </Button>
        {/* 已停用的记录没有「再停用一次」——那会写出一条什么都没改变的 provenance 记录。 */}
        {row.enabled ? (
          <Button size="sm" variant="outline" onClick={onDisable} data-testid={`${prefix}-row-${row.id}-disable`}>
            <Ban aria-hidden className="h-3 w-3" />
            {translate(locale, "bilingualR13R14.capCatalog.disable")}
          </Button>
        ) : null}
      </CardActions>
    ) : undefined,
  };
}

function definitionCardSpec(row: AgentListRow, prefix: string, locale: Locale): EntityCardSpec {
  return {
    leading: (
      <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-muted text-20 font-semibold text-muted-foreground">
        {row.initials}
      </span>
    ),
    title: row.name,
    titleTestId: `${prefix}-definition-${row.agentId}-name`,
    subtitle: row.roleLabel || row.role,
    badges: (
      <>
        <Badge tone="ai">{translate(locale, "bilingualR13R14.capCatalog.executableTag")}</Badge>
        <Badge tone="outline">{definitionVisibilityLabel(row.visibility, locale)}</Badge>
        <Badge tone={row.publishState === "运行中" ? "primary" : "outline"} data-testid={`${prefix}-definition-${row.agentId}-state`}>
          {definitionPublishStateLabel(row.publishState, locale)}
        </Badge>
      </>
    ),
    meta: <span>{translate(locale, "bilingualR13R14.capCatalog.skillMountCount", { count: row.skillCount })}</span>,
  };
}

/* ───────────────────────── 面板 ───────────────────────── */

function ListingDetail({
  row, ctx, canMutate, editHref, disabling, onRequestDisable, onCancelDisable, onDisableFailed, onClose,
}: {
  row: CapabilityListing;
  ctx: MutateContext;
  canMutate: boolean;
  editHref: string;
  disabling: CapabilityListing | null;
  onRequestDisable(): void;
  onCancelDisable(): void;
  onDisableFailed(message: string): void;
  onClose(): void;
}) {
  const { locale, t } = useI18n();
  const description = row.kind === "skill" ? skillCatalogDescription(row.workSkillId, row.taskDescription, locale) : undefined;
  const enabledText = skillStatusLabel("已启用", locale);
  const disabledText = skillStatusLabel("已停用", locale);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col divide-y divide-border-subtle">
        <KV k={t("bilingualR13R14.capCatalog.kvName")} v={row.kind === "skill" ? skillCatalogTitle(row.name, row.workSkillId, locale) : row.name} />
        {description && <KV k={t("bilingualR13R14.capCatalog.kvIntro")} v={description} />}
        <KV k="ID" v={<span className="font-mono text-11">{row.id}</span>} />
        <KV k={t("bilingualR13R14.skill.live.kvVisibility")} v={scopeLabel(row.scope, locale)} />
        <KV k={t("bilingualR13R14.capCatalog.kvStatus")} v={row.enabled ? enabledText : `${disabledText}${row.disabledReason ? ` · ${row.disabledReason}` : ""}`} />
        {row.endpoint ? <KV k={t("bilingualR13R14.capCatalog.kvEndpoint")} v={<span className="font-mono text-11">{row.endpoint}</span>} /> : null}
      </div>

      {canMutate && disabling ? (
        <CapabilityDisableDialog
          ctx={ctx}
          row={disabling}
          onClose={onCancelDisable}
          onFailed={onDisableFailed}
        />
      ) : null}

      {canMutate ? (
        <div className="flex flex-col gap-2">
          <span className="text-10 uppercase tracking-wide text-muted-foreground">{t("bilingualR13R14.capCatalog.editNameScopeHeading")}</span>
          <CapabilityEditForm ctx={ctx} row={row} onClose={onClose} />
        </div>
      ) : (
        <p className="text-11 text-muted-foreground">{t("bilingualR13R14.capCatalog.adminOnlyEdit", { singular: ctx.singular })}</p>
      )}

      {canMutate ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
          <Button asChild size="xs" variant="outline" data-testid={`${ctx.prefix}-detail-open-editor`}>
            <Link href={editHref}>
              {t("bilingualR13R14.capCatalog.openFullEditor")}
              <ArrowUpRight aria-hidden className="h-3 w-3" />
            </Link>
          </Button>
          {row.enabled && !disabling ? (
            <Button size="xs" variant="outline" onClick={onRequestDisable} data-testid={`${ctx.prefix}-detail-disable`}>
              <Ban aria-hidden className="h-3 w-3" />
              {t("bilingualR13R14.capCatalog.disableRemove")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {/*
        契约 `mutateCapability` 只有 add / update / disable 三个 op，没有硬删除：
        「停用」就是把它从可选目录里移走、并写一条 provenance——这里如实叫停用，
        不画一个其实只是停用的「删除」按钮。
      */}
      <p className="text-10 text-muted-foreground">
        {t("bilingualR13R14.capCatalog.noPermanentDeleteNote")}
      </p>
    </div>
  );
}

/**
 * F55 定义面板：字段来自 `listAgents` 的返回，一字不添。可改的只有后端本轮真接了
 * PATCH 的 `roleLabel`（`setAgentRoleLabel`）；「发布」走 `selfPublishAgent`。
 * 指令原文契约没暴露读路径，这里不摆一个会把它清空的编辑框。
 */
function DefinitionDetail({
  row, prefix, canMutate, onChanged,
}: {
  row: AgentListRow;
  prefix: string;
  canMutate: boolean;
  onChanged(message: string): void;
}) {
  const { locale, t } = useI18n();
  const [roleLabel, setRoleLabel] = React.useState(row.roleLabel);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => setRoleLabel(row.roleLabel), [row.agentId, row.roleLabel]);
  const id = `${prefix}-definition-${row.agentId}`;
  const dirty = roleLabel.trim() !== row.roleLabel;

  async function act(what: string, run: () => Promise<string>) {
    setBusy(true);
    setError(null);
    try {
      onChanged(await run());
    } catch (e) {
      setError(t("bilingualR13R14.capCatalog.actFailed", { action: what, message: describeMutateError(e, locale) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col divide-y divide-border-subtle">
        <KV k={t("bilingualR13R14.capCatalog.kvName")} v={row.name} />
        <KV k="Agent ID" v={<span className="font-mono text-11">{row.agentId}</span>} />
        <KV k={t("bilingualR13R14.capCatalog.kvInitials")} v={row.initials} />
        <KV k={t("bilingualR13R14.capCatalog.kvRole")} v={row.role} />
        <KV k={t("bilingualR13R14.skill.live.kvVisibility")} v={definitionVisibilityLabel(row.visibility, locale)} />
        <KV k={t("bilingualR13R14.capCatalog.kvPublishState")} v={definitionPublishStateLabel(row.publishState, locale)} />
        <KV k={t("bilingualR13R14.capCatalog.kvModel")} v={row.modelId ?? t("bilingualR13R14.capCatalog.unspecified")} />
        <KV k={t("bilingualR13R14.capCatalog.kvMountedSkills")} v={t("bilingualR13R14.capCatalog.countItems", { count: row.skillCount })} />
      </div>
      {canMutate ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-12" htmlFor={`${id}-role-label`}>
            <span className="text-10 uppercase tracking-wide text-muted-foreground">{t("bilingualR13R14.capCatalog.roleTitleLabel")}</span>
            <Input
              id={`${id}-role-label`}
              value={roleLabel}
              onChange={(e) => setRoleLabel(e.target.value)}
              disabled={busy}
              data-testid={`${id}-role-label`}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary"
              size="xs"
              disabled={busy || !dirty || roleLabel.trim() === ""}
              onClick={() =>
                void act(t("bilingualR13R14.capCatalog.actionSave"), async () => {
                  await setAgentRoleLabel(row.agentId, roleLabel.trim());
                  return t("bilingualR13R14.capCatalog.updatedRoleTitle", { name: row.name });
                })
              }
              data-testid={`${id}-save`}
            >
              {t("bilingualR13R14.capCatalog.saveRoleTitle")}
            </Button>
            {row.publishState === "草稿" ? (
              <Button
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void act(t("bilingualR13R14.capCatalog.actionPublish"), async () => {
                    const out = await selfPublishAgent(row.agentId);
                    return t("bilingualR13R14.capCatalog.publishedAgent", {
                      name: row.name,
                      state: definitionPublishStateLabel(out.publishState, locale),
                    });
                  })
                }
                data-testid={`${id}-publish`}
              >
                <Rocket aria-hidden className="h-3 w-3" />
                {t("bilingualR13R14.capCatalog.selfPublish")}
              </Button>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="text-11 text-destructive" data-testid={`${id}-error`}>{error}</p>
          ) : null}
          <p className="text-10 text-muted-foreground">
            {t("bilingualR13R14.capCatalog.noDeleteDefNote")}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** 「N 个进行中的调用」是契约明确要求显示的答案，不是统计口径。 */
function describeResult(result: MutateCapabilityResult, locale: Locale = "zh-CN"): string {
  return translate(locale, "bilingualR13R14.capCatalog.mutateResult", {
    name: result.listing.name,
    count: result.affectedInFlightCalls,
    eventId: result.provenanceEventId,
  });
}

function describeError(error: unknown, locale: Locale = "zh-CN"): string {
  if (error instanceof ApiError) return error.reasonCode ?? `HTTP ${error.status}`;
  if (error instanceof Error) return error.message;
  return translate(locale, "bilingualR13R14.common.unknownError");
}

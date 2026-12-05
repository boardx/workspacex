"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { translate } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import { Brain, List, Share2, RefreshCw, Loader2, AlertTriangle, Eye, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { KnowledgeList, KnowledgeEmpty } from "./knowledge-list";
import { KnowledgeGraphView } from "./knowledge-graph-view";
import { ClaimSourceDrawer } from "./claim-source-drawer";
import { PromotionResultList } from "./promotion-result-list";
import { NominationCard } from "./nomination-card";
import { usePromotionFlow, visibleNominations, type PromoteFn, type PromotionFailure } from "./use-promotion-flow";
import { countByTriState } from "@/lib/knowledge-graph-view";
import { describeHumanActionFailure, describePromotionFailure } from "@/lib/knowledge-graph-failure";
import { onOpenClaimSources, requestRememberStatement, takePendingClaimSources } from "@/lib/knowledge-graph-events";
import {
  knowledgeGraphErrorCode,
  type ClaimSources,
  type PromotionNominations,
  type PromotionResults,
  type ThreadKnowledge,
} from "@/lib/knowledge-graph-api";
import {
  claimTriState,
  KG_PROMOTE_MAX_BATCH,
  type KgClaim,
  type KgHumanAction,
} from "@repo/contracts/chat-knowledge-graph";

export type PanelStatus = "loading" | "error" | "ready";
export type PanelView = "list" | "graph";

/** 契约 `confirmClaims` 单批上限（`z.array(...).max(50)`）。 */
const CONFIRM_BATCH_MAX = 50;

/**
 * 写动作。
 *
 * - `apply`：人的编辑动作（F10，`applyHumanAction`）。失败时 reject，面板把错误翻成人话显示。
 *   真实 `/chat` 只在服务端 `canEdit=true` 时传（`useKnowledgeWriteActions`）；不传 = 一个编辑入口都不画。
 * - `onPromote`：记到我的长期记忆（F11，`promoteToPersonal`）。真实 `/chat` 只在服务端
 *   `canEdit && canPromote` 时传（`useKnowledgeWriteActions`）；逐条结果由面板显示，整批失败 reject。
 *   `choices` 只在回答 `needs_choice` 时带。
 * - `onReindex`：整理本会话（UC-KG-4，issue #4352 起真实 `/chat` 也传：所有者且抽取开着时，
 *   `useKnowledgeWriteActions` 接到 `requestReindex`）。「失败 · 重试」走同一条路。失败时 reject，面板把错误翻成人话。
 *   不传 ⇒ 对应入口不渲染——不画一排点了没反应的按钮。签核预览传演示实现。
 */
export interface KnowledgePanelWriteActions {
  readonly apply: (action: KgHumanAction) => Promise<void>;
  readonly onPromote?: PromoteFn;
  /** 项目中枢 R7：记到项目大脑（`promoteToProject`）。服务端 `canPromoteToProject` 时才传。 */
  readonly onPromoteToProject?: PromoteFn;
  readonly onReindex?: () => void | Promise<void>;
}

/** 面板读取失败的人话（按契约 `getThreadKnowledge.err`）；不是本束可识别的码时给通用说法。 */
export function threadKnowledgeErrorText(code: string | null | undefined, locale: Locale = "zh-CN"): string {
  if (code === "KG_NOT_VISIBLE") return translate(locale, "chatKnowledge.error.denied");
  if (code === "KG_THREAD_NOT_FOUND") return translate(locale, "chatKnowledge.error.notFound");
  return translate(locale, "chatKnowledge.error.unavailable");
}

function claimSourcesErrorText(e: unknown, locale: Locale = "zh-CN"): string {
  const code = knowledgeGraphErrorCode(e);
  if (code === "KG_NOT_VISIBLE") return translate(locale, "chatKnowledge.source.denied");
  // 看不见与不存在对外同一个出口（I-3：不泄露别人的记忆是否存在），所以两种可能都照实说。
  if (code === "KG_CLAIM_NOT_FOUND") return translate(locale, "chatKnowledge.source.notFound");
  return translate(locale, "chatKnowledge.source.failed");
}

/**
 * 会话右侧栏「记忆」页签（uc-18-3 R8）—— 列表/图切换 + 头部整理状态 + 可见范围 + 七态。
 * 七态：正常 / 加载 / 空 / 部分失败 / 错误 / 只读 / 超限——由 status + data + view 组合。
 * 数据来自 `getThreadKnowledge`（调用方取），来源抽屉经 `loadSources`（`getClaimSources`，按 claimId 取）。
 * F13：回答下的引用 chip 经 `requestOpenClaimSources` 打开抽屉——那一条可能是长期记忆里的，
 * 不在本会话的 `claims` 里，所以抽屉按 claimId 开，不要求先在列表里找到它。
 */
export function KnowledgePanel({
  status,
  data,
  errorCode,
  initialView = "list",
  onRetry,
  loadSources,
  writeActions,
  nominations = null,
  initialPromotionResult = null,
  onJumpToSource,
}: {
  status: PanelStatus;
  data: ThreadKnowledge | null;
  errorCode?: string | null;
  initialView?: PanelView;
  onRetry?: () => void;
  loadSources?: (claimId: string) => Promise<ClaimSources>;
  writeActions?: KnowledgePanelWriteActions;
  /** F11：AI 提名（`listPromotionNominations`）。只在能记到长期记忆时画，且只提名不执行。 */
  nominations?: PromotionNominations | null;
  initialPromotionResult?: PromotionResults | null;
  /** 来源抽屉的「跳到原消息」（F15 / E4）：真实 `/chat` 传，把那条消息滚到眼前并高亮；不传 = 签核预览，只回调不导航。 */
  onJumpToSource?: (input: { claim: KgClaim; sourceKind: string; sourceRef: string }) => void;
}) {
  const { t, locale } = useI18n();
  const [view, setView] = React.useState<PanelView>(initialView);
  const [selectMode, setSelectMode] = React.useState(false);
  const [selected, setSelected] = React.useState<Record<string, boolean>>({});
  const [nominationsDismissed, setNominationsDismissed] = React.useState(false);

  const drawer = useClaimSourcesDrawer(loadSources);
  const drawerClaim = drawer.data?.claim ?? null;
  const jumpTo = React.useMemo(
    () => (onJumpToSource === undefined || drawerClaim === null
      ? undefined
      : (sourceKind: string, sourceRef: string) => onJumpToSource({ claim: drawerClaim, sourceKind, sourceRef })),
    [onJumpToSource, drawerClaim],
  );
  const [actionError, setActionError] = React.useState<PromotionFailure | { readonly kind: "human"; readonly cause: unknown } | null>(null);

  /** 执行一个编辑动作；成功返回 true（对话框据此关闭），失败把人话挂在面板顶部并返回 false。 */
  const runAction = React.useCallback(async (action: KgHumanAction): Promise<boolean> => {
    if (!writeActions) return false;
    setActionError(null);
    try {
      await writeActions.apply(action);
      return true;
    } catch (e) {
      setActionError({ kind: "human", cause: e });
      return false;
    }
  }, [writeActions]);

  /** 「整理本会话」/「失败 · 重试」：失败把人话挂在面板顶部（同编辑动作）。 */
  const onReindexAction = writeActions?.onReindex;
  const reindex = React.useMemo(() => (onReindexAction === undefined ? undefined : () => {
    setActionError(null);
    void Promise.resolve()
      .then(() => onReindexAction())
      .catch((e: unknown) => { setActionError({ kind: "human", cause: e }); });
  }), [onReindexAction]);

  const canEdit = data?.canEdit ?? false;
  /** 编辑入口只在「服务端说可编辑」且「这些动作真的有通路」时渲染。 */
  const editable = canEdit && writeActions !== undefined;
  const onPromote = writeActions?.onPromote;
  const canPromote = (data?.canPromote ?? false) && canEdit && onPromote !== undefined;
  const promo = usePromotionFlow({
    onPromote: canPromote ? onPromote : undefined,
    onError: setActionError,
    initialResult: initialPromotionResult,
  });
  const promoResult = promo.result;
  const promoteClaims = canPromote ? (ids: string[]) => { void promo.run(ids); } : undefined;
  // 项目中枢 R7：记到项目大脑——独立的一条晋升流（结果、忙碌各自一份），与个人那条互不影响。
  const onPromoteToProject = writeActions?.onPromoteToProject;
  const canPromoteProject = (data?.canPromoteToProject ?? false) && onPromoteToProject !== undefined;
  const promoP = usePromotionFlow({ onPromote: canPromoteProject ? onPromoteToProject : undefined, onError: setActionError });
  const promotedToProject = promoP.result?.results.filter((r) => r.outcome === "promoted" || r.outcome === "merged_into_existing" || r.outcome === "coexisting").length ?? 0;
  const shownNominations = canPromote && !nominationsDismissed
    ? visibleNominations(nominations, data?.claims ?? [], promoResult)
    : null;
  /** 「全部确认」的对象：三态为「AI 记下的」的条目（有矛盾的不在内，服务端也会整批拒绝）。 */
  const pendingIds = (data?.claims ?? []).filter((c) => claimTriState(c.status) === "pending").map((c) => c.id);
  const counts = data ? countByTriState(data.claims) : { pending: 0, confirmed: 0, conflict: 0 };
  const selectedIds = Object.entries(selected).filter(([, v]) => v).map(([k]) => k);
  const claimLabel = (id: string) => data?.claims.find((c) => c.id === id)?.statement ?? id;
  const pendingCount = counts.pending;
  const openClaimById = drawer.open;

  // F13：回答下的引用 chip 请求打开某条来源。挂载时先接住「点击时面板还没挂载」的那一次，
  // 之后已挂载时的请求直接取走打开。
  React.useEffect(() => {
    const pending = takePendingClaimSources();
    if (pending !== null) openClaimById(pending);
    return onOpenClaimSources(() => {
      const id = takePendingClaimSources();
      if (id !== null) openClaimById(id);
    });
  }, [openClaimById]);

  return (
    <div className="relative flex h-full flex-col" data-testid="kg-panel">
      {/* 头部：标题 + 可见范围 + 整理状态 + 列表/图切换 */}
      <div className="flex flex-col gap-2 border-b border-border-subtle p-3">
        <div className="flex items-center gap-2">
          <Brain aria-hidden className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-12 font-medium" data-testid="kg-panel-title">
            {data ? t("chatKnowledge.titleCount", { count: data.claims.length }) : t("chatKnowledge.title")}
          </h2>
          {data && !canEdit ? (
            <Badge tone="outline" data-testid="kg-readonly-badge">{t("chatKnowledge.readonly")}</Badge>
          ) : null}
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant={view === "list" ? "secondary" : "ghost"}
              size="xs"
              aria-label={t("chatKnowledge.list")}
              aria-pressed={view === "list"}
              data-active={view === "list"}
              data-testid="kg-view-list"
              onClick={() => setView("list")}
            >
              <List aria-hidden className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant={view === "graph" ? "secondary" : "ghost"}
              size="xs"
              aria-label={t("chatKnowledge.graph")}
              aria-pressed={view === "graph"}
              data-active={view === "graph"}
              data-testid="kg-view-graph"
              onClick={() => setView("graph")}
            >
              <Share2 aria-hidden className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* U-6：可见范围常驻（带文字 + 图标，不只靠颜色） */}
        {data ? (
          <span
            className="flex w-fit items-center gap-1 rounded-control bg-muted px-1.5 py-0.5 text-10 text-muted-foreground"
            data-testid="kg-visibility"
            data-visibility={data.visibility}
          >
            {data.visibility === "owner_only" ? (
              <Lock aria-hidden className="h-3 w-3" />
            ) : (
              <Eye aria-hidden className="h-3 w-3" />
            )}
            {t(data.visibility === "owner_only" ? "chatKnowledge.visibility.owner" : "chatKnowledge.visibility.members")}
          </span>
        ) : null}

        {/* 整理状态行（uc-18-1 R8） */}
        {data ? <IngestionStatus data={data} onReindex={reindex} /> : null}

        {/* 三态计数 */}
        {data && data.claims.length > 0 ? (
          <div className="flex items-center gap-1.5" data-testid="kg-tri-counts">
            <Badge tone="warning">{t("aboutMemory.tri.pending")} {counts.pending}</Badge>
            <Badge tone="success">{t("aboutMemory.tri.confirmed")} {counts.confirmed}</Badge>
            <Badge tone="danger">{t("aboutMemory.tri.conflict")} {counts.conflict}</Badge>
          </div>
        ) : null}

        {/* issue #4179（F17 手动入口 ②）—— 手打一句话，走同一条「记住」确认卡路径 */}
        {editable ? <RememberQuickAdd /> : null}

        {/* 记到长期记忆入口（个人线程 canPromote）/ 记到项目大脑入口（项目线程 canPromoteToProject，R7） */}
        {data && (canPromote || canPromoteProject) && data.claims.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {selectMode ? (
              <>
                {canPromote ? (
                <Button variant="primary"
                  size="xs"
                  disabled={selectedIds.length === 0 || selectedIds.length > KG_PROMOTE_MAX_BATCH || promo.busy}
                  data-testid="kg-promote-submit"
                  onClick={() => {
                    void promo.run(selectedIds);
                    setSelectMode(false);
                    setSelected({});
                  }}
                >
                  {t("chatKnowledge.promotion.saveMany", { count: selectedIds.length })}
                </Button>
                ) : null}
                {canPromoteProject ? (
                <Button
                  size="xs"
                  variant={canPromote ? "outline" : undefined}
                  disabled={selectedIds.length === 0 || selectedIds.length > KG_PROMOTE_MAX_BATCH || promoP.busy}
                  data-testid="kg-promote-project-submit"
                  onClick={() => {
                    void promoP.run(selectedIds);
                    setSelectMode(false);
                    setSelected({});
                  }}
                >
                  {t("chatKnowledge.panel.projectSaveMany", { count: selectedIds.length })}
                </Button>
                ) : null}
                <Button size="xs" variant="ghost" data-testid="kg-promote-cancel" onClick={() => { setSelectMode(false); setSelected({}); }}>
                  {t("common.cancel")}
                </Button>
                {/* U-3：点这个按钮本身就算确认——先说清楚，再让人点 */}
                <span className="text-10 text-muted-foreground" data-testid="kg-promote-hint">
                  {selectedIds.length > KG_PROMOTE_MAX_BATCH
                    ? t("chatKnowledge.panel.limitHint", { limit: KG_PROMOTE_MAX_BATCH })
                    : t("chatKnowledge.promotion.confirms")}
                </span>
              </>
            ) : (
              <Button size="xs" variant="outline" disabled={promo.busy || promoP.busy} data-testid="kg-promote-enter" onClick={() => setSelectMode(true)}>
                {promo.busy || promoP.busy ? <Loader2 aria-hidden className="h-3 w-3 animate-spin" /> : null}
                {t(canPromote ? "chatKnowledge.panel.enterPersonal" : "chatKnowledge.panel.enterProject")}
              </Button>
            )}
            {promotedToProject > 0 ? (
              <span className="text-10 text-muted-foreground" data-testid="kg-promote-project-result">{t("chatKnowledge.panel.projectResult", { count: promotedToProject })}</span>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 主体 */}
      <div className="flex-1 overflow-y-auto p-3">
        {actionError !== null ? (
          <div
            role="alert"
            className="mb-3 flex items-start gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-11 text-destructive"
            data-testid="kg-action-error"
          >
            <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">{actionError.kind === "human" ? describeHumanActionFailure(actionError.cause, locale) : describePromotionFailure(actionError.cause, locale)}</span>
            <button
              type="button"
              className="text-10 text-muted-foreground underline-offset-2 transition-colors duration-base hover:underline"
              onClick={() => setActionError(null)}
              data-testid="kg-action-error-dismiss"
            >
              {t("chatKnowledge.panel.dismissError")}
            </button>
          </div>
        ) : null}
        {status === "loading" ? (
          <div data-testid="loading" className="flex flex-col gap-3" aria-busy="true">
            <div className="h-4 w-24 animate-pulse rounded bg-muted" />
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : null}

        {status === "error" ? (
          <div className="flex flex-col items-start gap-2" data-testid="err-panel" role="alert">
            <div className="flex items-center gap-1.5 text-12 text-destructive">
              <AlertTriangle aria-hidden className="h-4 w-4" />
              {t("chatKnowledge.error.title")}
            </div>
            <p className="text-11 text-muted-foreground" data-testid="kg-error-reason">
              {threadKnowledgeErrorText(errorCode, locale)}
            </p>
            {onRetry ? (
              <Button size="xs" variant="outline" data-testid="kg-error-retry" onClick={onRetry}>
                <RefreshCw aria-hidden className="h-3 w-3" />
                {t("chatKnowledge.retry")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {status === "ready" && data ? (
          data.claims.length === 0 && data.objects.length === 0 ? (
            <KnowledgeEmpty onReindex={reindex} />
          ) : view === "list" ? (
            <div className="flex flex-col gap-3">
              {shownNominations ? (
                <NominationCard
                  // 提名列表变了（记下了一部分）⇒ 勾选从头来
                  key={shownNominations.nominations.map((n) => n.claimId).join("|")}
                  data={shownNominations}
                  claimLabel={claimLabel}
                  onPromote={promoteClaims}
                  onDismiss={() => setNominationsDismissed(true)}
                  busy={promo.busy}
                />
              ) : null}
              {promoResult ? (
                <div className="rounded-lg border border-border-subtle bg-muted/40 p-2" data-testid="kg-promotion-summary">
                  <p className="mb-1.5 text-11 font-medium text-muted-foreground" role="status">
                    {promotionSummaryText(promoResult, locale)}
                  </p>
                  <PromotionResultList
                    data={promoResult}
                    claimLabel={claimLabel}
                    onChoice={canPromote ? promo.choose : undefined}
                    busy={promo.busy}
                  />
                </div>
              ) : null}
              {/* U-2：列表头部「全部确认」批量 —— 只在有「AI 记下的」且可编辑时出现 */}
              {editable && pendingCount > 0 && !selectMode ? (
                <div className="flex items-center justify-between rounded-md border border-border-subtle bg-muted/40 px-2 py-1.5">
                  <span className="text-11 text-muted-foreground">{t("chatKnowledge.panel.pending", { count: pendingCount })}</span>
                  <Button
                    size="xs"
                    variant="primary"
                    data-testid="kg-confirm-all"
                    onClick={() => {
                      void runAction({ type: "confirmClaims", claimIds: pendingIds.slice(0, CONFIRM_BATCH_MAX) });
                    }}
                  >
                    {t("chatKnowledge.panel.confirmAll")}
                  </Button>
                </div>
              ) : null}
              <KnowledgeList
                claims={data.claims}
                objects={data.objects}
                canEdit={editable}
                selectable={selectMode}
                selected={selected}
                onToggleSelect={(id, next) => setSelected((s) => ({ ...s, [id]: next }))}
                onOpenSource={(c: KgClaim) => drawer.open(c.id)}
                onApply={editable ? runAction : undefined}
                onPromote={promoteClaims}
              />
            </div>
          ) : (
            <KnowledgeGraphView data={data} onOpenClaim={openClaimById} />
          )
        ) : null}
      </div>

      <ClaimSourceDrawer
        data={drawer.data}
        open={drawer.isOpen}
        loading={drawer.loading}
        error={drawer.error}
        onRetry={drawer.retry}
        onClose={drawer.close}
        onJumpTo={jumpTo}
      />
    </div>
  );
}

/** 逐条结果上方那一行：几条记下了，几条还要你选 / 没记下（原因见下面逐条）。 */
function promotionSummaryText(result: PromotionResults, locale: Locale = "zh-CN"): string {
  const done = result.results.filter((r) => r.outcome !== "needs_choice" && r.outcome !== "rejected").length;
  const choosing = result.results.filter((r) => r.outcome === "needs_choice").length;
  const rejected = result.results.filter((r) => r.outcome === "rejected").length;
  const parts = [translate(locale, "chatKnowledge.panel.summaryDone", { count: done })];
  if (choosing > 0) parts.push(translate(locale, "chatKnowledge.panel.summaryChoosing", { count: choosing }));
  if (rejected > 0) parts.push(translate(locale, "chatKnowledge.panel.summaryRejected", { count: rejected }));
  return parts.join(" · ");
}

/**
 * 来源抽屉的取数状态。换一条时丢弃上一条的在途结果（按请求代次），不让慢响应覆盖新选中的那条。
 */
export function useClaimSourcesDrawer(loadSources: ((claimId: string) => Promise<ClaimSources>) | undefined) {
  const { locale } = useI18n();
  const [claim, setClaim] = React.useState<string | null>(null);
  const [data, setData] = React.useState<ClaimSources | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [failure, setFailure] = React.useState<{ kind: "unavailable" } | { kind: "cause"; cause: unknown } | null>(null);
  const generation = React.useRef(0);

  const load = React.useCallback((target: string) => {
    const gen = ++generation.current;
    setClaim(target);
    setData(null);
    setFailure(null);
    if (!loadSources) {
      setLoading(false);
      setFailure({ kind: "unavailable" });
      return;
    }
    setLoading(true);
    loadSources(target).then(
      (value) => {
        if (gen !== generation.current) return;
        setData(value);
        setLoading(false);
      },
      (e: unknown) => {
        if (gen !== generation.current) return;
        setFailure({ kind: "cause", cause: e });
        setLoading(false);
      },
    );
  }, [loadSources]);

  const close = React.useCallback(() => {
    generation.current += 1;
    setClaim(null);
    setData(null);
    setLoading(false);
    setFailure(null);
  }, []);

  const retry = React.useCallback(() => { if (claim) load(claim); }, [claim, load]);

  const error = failure === null ? null : failure.kind === "unavailable"
    ? translate(locale, "chatKnowledge.source.unavailable") : claimSourcesErrorText(failure.cause, locale);
  return { isOpen: claim !== null, data, loading, error, open: load, close, retry };
}

/**
 * issue #4179（F17 手动入口 ②）—— 面板「+ 记一条」：手打一句话，走 F17 已有的「记住」确认卡
 * 路径（`cards.open(..., { kind: "remember", statement })`），**不新增契约操作**。
 *
 * 这里只 `requestRememberStatement`（`lib/knowledge-graph-events.ts`）——真正把它送进
 * `detectMemoryIntent` → `cards.open` 的是订阅方 `copilotkit-v2-panel-body.tsx` 的 `send()`
 * （加「记住：」前缀，当一条新消息发出去）。提交后清空输入框、收起表单；回答下方随后出现的是
 * **确认卡**，不是直接写入——是否真的记住仍要用户在那张卡上再点一次「记住」（F17 既有规矩，
 * 这条手动入口不绕过它）。
 */
function RememberQuickAdd(): JSX.Element {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState("");

  if (!open) {
    return (
      <Button size="xs" variant="outline" data-testid="kg-remember-quick-add-open" onClick={() => setOpen(true)}>
        {t("chatKnowledge.panel.quickAdd")}
      </Button>
    );
  }

  const submit = () => {
    const trimmed = text.trim();
    if (trimmed === "") return;
    requestRememberStatement(trimmed);
    setText("");
    setOpen(false);
  };

  return (
    <form
      className="flex items-center gap-1.5"
      data-testid="kg-remember-quick-add-form"
      onSubmit={(e) => { e.preventDefault(); submit(); }}
    >
      <Input
        autoFocus
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("chatKnowledge.panel.quickPlaceholder")}
        aria-label={t("chatKnowledge.panel.quickLabel")}
        data-testid="kg-remember-quick-add-input"
        className="h-7 flex-1 text-11"
      />
      <Button variant="primary"
        size="xs"
        type="submit"
        disabled={text.trim().length === 0}
        data-testid="kg-remember-quick-add-submit"
      >
        {t("chatKnowledge.panel.quickSubmit")}
      </Button>
      <Button
        size="xs"
        type="button"
        variant="ghost"
        data-testid="kg-remember-quick-add-cancel"
        onClick={() => { setText(""); setOpen(false); }}
      >
        {t("common.cancel")}
      </Button>
    </form>
  );
}

/**
 * issue #4178 —— 队列恒空不等于「已整理到最新」：抽取压根没开（部署没配置模型，或本组织
 * 没打开，见契约 `extractionActive`）时，队列永远是空的，此前这里会一直显示「已整理到最新」——
 * 那是队列恒空造成的假象，不是真的整理完了。抽取没开时改说「自动记忆未开启」，与忙碌 /
 * 失败两态用不同的 `data-testid` 区分（面板测试与本函数逐条断言）。
 */
function IngestionStatus({ data, onReindex }: { data: ThreadKnowledge; onReindex?: () => void }) {
  const { t } = useI18n();
  const { queued, running, failed } = data.ingestion;
  const busy = queued + running > 0;
  if (!data.extractionActive) {
    // issue #4352（人类决定 2026-09-27）：关着期间发的消息照旧不排队（不改行为），这里把后果说清楚。
    return (
      <div className="flex flex-col gap-0.5" data-testid="kg-ingestion-inactive">
        <p className="text-10 text-muted-foreground">{t("chatKnowledge.ingestion.off")}</p>
        <p className="text-10 text-muted-foreground" data-testid="kg-ingestion-inactive-hint">
          {t("chatKnowledge.ingestion.offHint")}
        </p>
      </div>
    );
  }
  if (!busy && failed === 0) {
    return (
      <div className="flex items-center gap-2">
        <p className="text-10 text-muted-foreground" data-testid="kg-ingestion-idle">
          {t("chatKnowledge.ingestion.current")}
        </p>
        {onReindex ? (
          <Button size="xs" variant="ghost" data-testid="kg-reindex" onClick={onReindex}>
            <RefreshCw aria-hidden className="h-3 w-3" />
            {t("chatKnowledge.list.organize")}
          </Button>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="kg-ingestion-status">
      {busy ? (
        <span className="flex items-center gap-1 text-10 text-muted-foreground" data-testid="kg-ingestion-running">
          <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
          {t("chatKnowledge.ingestion.busy", { count: queued + running })}
        </span>
      ) : null}
      {failed > 0 ? (
        <span className="flex items-center gap-1.5" data-testid="kg-ingestion-failed">
          <Badge tone="danger">{t("chatKnowledge.ingestion.failed", { count: failed })}</Badge>
          {onReindex ? (
            <Button size="xs" variant="ghost" data-testid="kg-ingestion-retry" onClick={onReindex}>
              <RefreshCw aria-hidden className="h-3 w-3" />
              {t("chatKnowledge.retry")}
            </Button>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

"use client";

import { Modal } from "@/components/files/overlay";
import { ResourceCard, ResourceCardTags } from "@/components/ui/resource-card";
import * as React from "react";
import { translate } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import type { Locale } from "@repo/contracts/locale";
import { translatedText } from "@/lib/entity-localization";
import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import { DeniedState, ErrorState, LoadingSkeleton } from "@/components/work-stack/states";
import { Bot, FileText, MessageCircle, UserRoundPlus, Workflow } from "lucide-react";
import { agentTaskExamples, directoryWorkflowStatus } from "@/lib/agent-directory-tasks";
import { workflowLabelsOf } from "@/lib/workflow-catalog-title-copy";
import {
  AGENT_ROLE_CATEGORIES,
  agentDisplayName,
  agentSubtitle,
  roleCategoryLabel,
  listAgentDirectory,
  type AgentDirectoryCard,
  type AgentRoleCategory,
} from "@/lib/agent-directory";
import { isGuestModeActive, listGuestOfficialDigitalExperts } from "@/lib/guest-skills-agents-store";

/**
 * AG04（契约束 agent-role UC-4，ui.md）—— 成员 Agent 目录：`/agent` 路由的客户端组件。
 * 接真实后端 `GET /agents/directory`（`listAgentDirectory`）——没有 mock 数据、没有示例卡片。
 * 空结果就是真实空态（同 `skill-catalog-live.tsx` 头注①的同一条纪律）。
 *
 * 就绪状态只暴露两档文案给成员（R5：「不列授权详情」）——契约三档
 * （ready/missing/unknown）里 `missing`/`unknown` 一律显示「能力未就绪」，不区分「明确缺失」
 * 与「查不到」，那条区分本身就是授权细节。
 */
function ReadinessBadge({ card, locale }: { card: AgentDirectoryCard; locale: Locale }) {
  const status = directoryWorkflowStatus(card, locale);
  return <Badge tone={status.tone} data-testid="agent-card-readiness" title={status.description} className="shrink-0 whitespace-nowrap text-12">{status.label}</Badge>;
}

/**
 * uiux-r5 #3.2：「部分能力待开通」要说清缺什么。契约只给三档就绪度（R5 不列授权详情），所以原因按
 * 角色类别映射成人话——销售类缺的是 CRM 连接；其余给通用说明。不含授权码 / 内部名。
 */
export function readinessReasonText(
  card: Pick<AgentDirectoryCard, "readiness" | "roleCategory">,
  locale: Locale = "zh-CN",
): string | null {
  if (card.readiness === "ready") return null;
  if (card.roleCategory === "sales") return translate(locale, "bilingualR13R14.agentDir.readinessSales");
  if (card.roleCategory === "customer_success") return translate(locale, "bilingualR13R14.agentDir.readinessCs");
  return translate(locale, "bilingualR13R14.agentDir.readinessGeneral");
}

function AgentCard({ card, onStartChat }: { card: AgentDirectoryCard; onStartChat: (agentId: string, prefill?: string) => void }) {
  const { locale, t } = useI18n();
  const [opened, setOpened] = React.useState(false);
  const name = agentDisplayName(card, locale);
  const matchingDisplay =
    card.display?.requestedLocale === locale
      ? card.display
      : locale === "zh-CN" && card.display?.requestedLocale !== "en"
        ? card.display
        : undefined;
  const avatarAlt = translatedText(matchingDisplay, "avatarAlt");
  const subtitle = agentSubtitle(card, null, locale);
  const detailHref = `/agent/${encodeURIComponent(card.agentId)}`;
  const workflowLabels = workflowLabelsOf(card, locale);
  const readinessReason = readinessReasonText(card, locale);
  // uiux-r5 #3.1：没有标签的数字人（通用助手）用角色类别兜一枚中性标签，不留空行。
  const displayTags = card.tags.length > 0 ? card.tags : [roleCategoryLabel(card.roleCategory ?? "general", locale)];
  const workflowsLine = workflowLabels.length > 0
    ? t("bilingualR13R14.agentDir.workflowsLine", { workflows: workflowLabels.join(locale === "en" ? ", " : "、") })
    : null;
  const examples = agentTaskExamples(card, locale);
  const clauseMax = locale === "en" ? 140 : 40;
  return (
    <>
    <ResourceCard
      testId={`agent-card-${card.agentId}`}
      className="h-36 shadow-none"
      ariaLabel={name}
      onClick={() => setOpened(true)}
      leading={card.avatar ? <Avatar data-testid={opened ? undefined : "agent-card-avatar"} initials={card.initials} avatarKey={card.avatar.key} {...(avatarAlt ? { "aria-label": avatarAlt } : locale === "en" ? { "aria-label": `${name} avatar` } : {})} tone="ai" className="h-16 w-16 text-20" /> : <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Bot aria-hidden className="h-8 w-8" /></span>}
      title={name}
      subtitle={<span className="line-clamp-2">{firstClause(subtitle || card.roleLabel || "Agent", clauseMax)}</span>}
      badges={<Badge tone="neutral">{t("bilingualR13R14.agentDir.enabledBadge")}</Badge>}
    />
      {opened ? <Modal title={name} onClose={() => setOpened(false)} testid="agent-card-details" width="lg">
    <ResourceCard
      testId={`agent-card-detail-${card.agentId}`}
      className="shadow-none [&_h3]:text-16 [&_p]:text-14"
      ariaLabel={name}
      leading={
        <Avatar
          data-testid="agent-card-avatar"
          initials={card.initials}
          avatarKey={card.avatar?.key ?? null}
          {...(avatarAlt ? { "aria-label": avatarAlt } : locale === "en" ? { "aria-label": `${name} avatar` } : {})}
          tone="ai"
          className="h-16 w-16 text-20"
        />
      }
      title={
        <Link
          href={detailHref}
          data-testid="agent-card-detail-link"
          aria-label={t("bilingualR13R14.agentDir.viewDetailAria", { name })}
          className="rounded-sm underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {name}
        </Link>
      }
      subtitle={subtitle ? <span data-testid="agent-card-subtitle" title={subtitle}>{firstClause(subtitle, clauseMax)}</span> : undefined}
      badges={card.catalogSource === "official" ? <Badge tone="ai" data-testid="agent-card-official-badge">{t("bilingualR13R14.agentDir.officialBadge")}</Badge> : undefined}
      tags={<ResourceCardTags tags={displayTags} max={2} testId="agent-card-tags" />}
      meta={
        <>
          <span data-testid="agent-card-workflows" className="flex min-w-0 items-center gap-1 truncate">
            <Workflow aria-hidden className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 truncate" title={workflowsLine ?? undefined}>{workflowsLine ?? t("bilingualR13R14.agentDir.directChatProgress")}</span>
          </span>
          <div className="flex flex-wrap gap-2">
            <Badge tone="success" data-testid="agent-card-conversation-status" className="whitespace-nowrap text-12"><MessageCircle aria-hidden className="h-3.5 w-3.5" />{t("bilingualR13R14.agentDir.chatAvailable")}</Badge>
            <ReadinessBadge card={card} locale={locale} />
          </div>
        </>
      }
      actions={
        <>
          <Button asChild size="sm" variant="outline">
            <Link href={detailHref} data-testid="agent-card-view-detail">{t("bilingualR13R14.agentDir.viewCapabilities")}</Link>
          </Button>
          <Button
            size="md"
            variant="primary"
            className="ml-auto"
            data-testid="agent-card-start-chat"
            title={readinessReason ?? undefined}
            onClick={() => onStartChat(card.agentId)}
          >
            {t("bilingualR13R14.agentDir.startTask")}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-2 py-2" aria-label={t("bilingualR13R14.agentDir.taskExamplesAria", { name })} data-testid="agent-card-task-examples">
        {examples.map((example) => (
          <Button key={example.label} type="button" size="sm" variant="outline" className="h-auto min-h-9 whitespace-normal text-left text-12" onClick={() => onStartChat(card.agentId, example.prompt)}>
            <FileText aria-hidden className="h-4 w-4 shrink-0" />{example.label}
          </Button>
        ))}
      </div>
      {readinessReason !== null ? (
        <p data-testid="agent-card-readiness-reason" title={readinessReason} className="line-clamp-2 min-h-[2rem] text-11 text-muted-foreground">{readinessReason}</p>
      ) : null}
    </ResourceCard>
      </Modal> : null}
    </>
  );
}

const GRID = "grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3";
const GROUP_THRESHOLD = 9;

function sortByCategory(cards: readonly AgentDirectoryCard[]): readonly AgentDirectoryCard[] {
  const rank = (c: AgentDirectoryCard) => (c.roleCategory ? AGENT_ROLE_CATEGORIES.indexOf(c.roleCategory) : AGENT_ROLE_CATEGORIES.length);
  return [...cards].sort((a, b) => rank(a) - rank(b));
}

export interface AgentDirectoryProps {
  /** 测试/宿主可注入；默认使用真实 `listAgentDirectory`。 */
  fetchDirectory?: (filters: { roleCategory?: AgentRoleCategory; q?: string; locale?: Locale }) => Promise<readonly AgentDirectoryCard[]>;
  onStartChat?: (agentId: string, prefill?: string) => void;
  /** Authenticated, organization-scoped host owns the actual offer and imports. */
  officialRoles?: React.ReactNode;
  canManageOfficial?: boolean;
  directoryRefreshKey?: number;
}

type LoadState =
  | { readonly kind: "loading" }
  | { readonly kind: "denied" }
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "ready"; readonly cards: readonly AgentDirectoryCard[] };

export function AgentDirectory({ fetchDirectory = listAgentDirectory, onStartChat, officialRoles, canManageOfficial = false, directoryRefreshKey = 0 }: AgentDirectoryProps) {
  const { locale, t } = useI18n();
  const [tab, setTab] = React.useState<"organization" | "official">("organization");
  const [category, setCategory] = React.useState<AgentRoleCategory | "all">("all");
  const [query, setQuery] = React.useState("");
  const [state, setState] = React.useState<LoadState>({ kind: "loading" });
  const requestId = React.useRef(0);

  const load = React.useCallback((filters: { roleCategory?: AgentRoleCategory; q?: string }) => {
    const id = ++requestId.current;
    setState({ kind: "loading" });
    fetchDirectory({ ...filters, locale }).then(
      (cards) => { if (requestId.current === id) setState({ kind: "ready", cards }); },
      (error: unknown) => {
        if (requestId.current !== id) return;
        if (error instanceof ApiError && error.status === 401) {
          if (isGuestModeActive()) {
            setState({
              kind: "ready",
              cards: listGuestOfficialDigitalExperts({ ...filters, locale }),
            });
            return;
          }
          setState({ kind: "denied" });
          return;
        }
        // 不把 reasonCode / error.message 端上屏（曾显示「AGENT_NOT_FOUND」）：只说人话。
        setState({
          kind: "error",
          message: error instanceof ApiError
            ? httpFailureText(error.status, locale)
            : translate(locale, "bilingualR13R14.agentDir.networkError"),
        });
      },
    );
  }, [fetchDirectory, locale]);

  React.useEffect(() => {
    if (tab !== "organization") return;
    const filters = { roleCategory: category === "all" ? undefined : category, q: query.trim() || undefined };
    const timer = window.setTimeout(() => load(filters), query ? 250 : 0);
    return () => { window.clearTimeout(timer); requestId.current += 1; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` 依赖 `fetchDirectory`，两者一起触发即可
  }, [category, query, load, tab, directoryRefreshKey]);

  React.useEffect(() => { if (directoryRefreshKey > 0) setTab("organization"); }, [directoryRefreshKey]);

  const handleStartChat = onStartChat ?? (() => { /* 未接线的宿主：无操作，不假装跳转 */ });

  return (
    <div data-testid="agent-directory" className="flex h-full min-h-0 flex-col">
      <header className="border-b border-border">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 md:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-24 font-bold text-background-foreground">{t("bilingualR13R14.agentDir.title")}</h1>
              <p className="mt-1 text-14 text-muted-foreground">{t("bilingualR13R14.agentDir.subtitle")}</p>
            </div>
            {officialRoles && canManageOfficial && tab === "organization" ? (
              <Button type="button" variant="outline" onClick={() => setTab("official")} data-testid="agent-directory-enable-official">
                <UserRoundPlus aria-hidden className="h-4 w-4" />{t("bilingualR13R14.agentDir.manageOfficial")}
              </Button>
            ) : null}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {officialRoles ? (
              <div className="flex shrink-0 gap-1 rounded-control bg-muted p-1" aria-label={t("bilingualR13R14.agentDir.scopeAria")}>
                <Button type="button" variant={tab === "organization" ? "primary" : "ghost"} aria-pressed={tab === "organization"} onClick={() => setTab("organization")}>{t("bilingualR13R14.agentDir.tabOrganization")}</Button>
                <Button type="button" variant={tab === "official" ? "primary" : "ghost"} aria-pressed={tab === "official"} onClick={() => setTab("official")}>{t("bilingualR13R14.agentDir.tabOfficial")}</Button>
              </div>
            ) : null}
            {tab === "organization" ? (
              <Input data-testid="agent-directory-search" placeholder={t("bilingualR13R14.agentDir.searchPlaceholder")} value={query}
                onChange={(event) => setQuery(event.target.value)} aria-label={t("bilingualR13R14.agentDir.searchAria")} className="min-w-0 sm:flex-1" />
            ) : null}
          </div>
          {tab === "organization" ? (
            <div data-testid="agent-directory-filter-category" className="flex flex-wrap gap-1">
              <Button type="button" size="sm" variant={category === "all" ? "secondary" : "ghost"} aria-pressed={category === "all"} onClick={() => setCategory("all")}>{t("bilingualR13R14.agentDir.allCategories")}</Button>
              {AGENT_ROLE_CATEGORIES.map((c) => (
                <Button key={c} type="button" size="sm" variant={category === c ? "secondary" : "ghost"} aria-pressed={category === c} onClick={() => setCategory(c)}>{roleCategoryLabel(c, locale)}</Button>
              ))}
            </div>
          ) : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
       <div className="mx-auto w-full max-w-6xl px-4 py-4 md:px-6">
        {tab === "official" ? (
          <div data-testid="agent-directory-official">
            {officialRoles}
            <Button type="button" variant="outline" className="mt-4" onClick={() => setTab("organization")}>{t("bilingualR13R14.agentDir.viewOrgAgents")}</Button>
          </div>
        ) : (
          <>
            {directoryRefreshKey > 0 ? <p role="status" className="mb-4 text-14 text-muted-foreground">{t("bilingualR13R14.agentDir.configUpdated")}</p> : null}
        {state.kind === "loading" && <LoadingSkeleton testid="agent-directory-loading" />}
        {state.kind === "denied" && <DeniedState testid="agent-directory-denied" />}
        {state.kind === "error" && (
          <ErrorState
            testid="agent-directory-error"
            message={t("bilingualR13R14.agentDir.loadError", { message: state.message })}
            onRetry={() => load({ roleCategory: category === "all" ? undefined : category, q: query.trim() || undefined })}
          />
        )}
        {state.kind === "ready" && state.cards.length === 0 && (
          <div data-testid="agent-directory-empty" className="flex flex-col items-center gap-2 rounded-card border border-dashed border-border px-4 py-12 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-ai-tint text-ai-tint-foreground">
              <Bot aria-hidden className="h-5 w-5" />
            </span>
            <p className="text-14 font-medium text-background-foreground">
              {query.trim() || category !== "all" ? t("bilingualR13R14.agentDir.emptyFilteredTitle") : t("bilingualR13R14.agentDir.emptyOrgTitle")}
            </p>
            <p className="max-w-md text-12 text-muted-foreground">
              {query.trim() || category !== "all"
                ? t("bilingualR13R14.agentDir.emptyFilteredHint")
                : t("bilingualR13R14.agentDir.emptyOrgHint")}
            </p>
            {(query.trim() || category !== "all") && (
              <Button size="sm" variant="outline" onClick={() => { setQuery(""); setCategory("all"); }}>{t("bilingualR13R14.agentDir.clearFilters")}</Button>
            )}
          </div>
        )}
        {state.kind === "ready" && state.cards.length > 0 && (
          // 卡片少时（每类一两张）按类分组会变成一列单卡、右半屏空着（uiux-r1 #3 P0-1）——
          // 超过一屏的量才分组，否则一张网格铺满容器。
          state.cards.length > GROUP_THRESHOLD ? (
            <div className="flex flex-col gap-6">
              {AGENT_ROLE_CATEGORIES.filter((c) => state.cards.some((card) => card.roleCategory === c)).map((c) => (
                <section key={c} data-testid={`agent-directory-group-${c}`}>
                  <h2 className="mb-3 text-12 font-medium text-muted-foreground">{roleCategoryLabel(c, locale)}</h2>
                  <div className={GRID}>
                    {state.cards.filter((card) => card.roleCategory === c).map((card) => (
                      <AgentCard key={card.agentId} card={card} onStartChat={handleStartChat} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div data-testid="agent-directory-grid" className={GRID}>
              {sortByCategory(state.cards).map((card) => (
                <AgentCard key={card.agentId} card={card} onStartChat={handleStartChat} />
              ))}
            </div>
          )
        )}
            {state.kind === "ready" && state.cards.length > 0 ? (
              <p className="mt-5 text-12 text-muted-foreground">{t("bilingualR13R14.agentDir.examplesFootnote")}</p>
            ) : null}
            {officialRoles ? <Button type="button" variant="ghost" className="mt-3" onClick={() => setTab("official")}>{t("bilingualR13R14.agentDir.browseOfficial")}</Button> : null}
          </>
        )}
       </div>
      </div>
    </div>
  );
}

/**
 * 卡片描述只取到句子边界（uiux-r2 #3.3 / uiux-r3 #3.2：不在半句中间断）；完整文字放 title 提示。
 * 句子边界只认 。！？——「；」「，」后面还有半句话，停在那里读起来就是被截断的。第一句本身就超长时，
 * 退到最后一个分句处收成完整的一句（句号结尾，不挂省略号）。渲染处不再叠 CSS 行数截断，
 * 否则这里取好的整句又会被视觉上切一刀。
 */
export function firstClause(text: string, max = 40): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const m = /^[^。！？!?]*[。！？!?]/.exec(t);
  const sentence = m ? m[0] : t;
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max);
  const at = Math.max(cut.lastIndexOf("；"), cut.lastIndexOf("，"), cut.lastIndexOf("、"));
  return at > 8 ? `${cut.slice(0, at)}。` : sentence;
}

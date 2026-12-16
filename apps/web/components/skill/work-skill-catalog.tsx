"use client";

import * as React from "react";
import { ResourceCard } from "@/components/ui/resource-card";
import { capabilityCardSpec } from "@/components/admin/capability-card";
import { useI18n } from "@/lib/i18n/provider";
import type { Locale } from "@/lib/i18n/locale";
import { translate, type MessageKey } from "@/lib/i18n/messages";
import { localizedText } from "@/lib/entity-localization";
import { WORK_SKILL_NAMES, workSkillDisplayName } from "@/lib/work-skill-display-copy";
import { EntityLocalizationPanel } from "@/components/localization/entity-localization-editor";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { z } from "zod";
import { ApiError } from "@/lib/api-client";
import { workSkillMeta } from "@repo/contracts";
import {
  WORK_SKILL_CHANNEL_TRANSITIONS,
  getWorkSkillCatalogEntry,
  getWorkSkillReadiness,
  listWorkSkillCatalog,
  updateWorkSkillCatalogEntry,
  type WorkSkillCatalogDetail,
  type WorkSkillCatalogItem,
  type WorkSkillChannel,
  type WorkSkillReadiness,
} from "@/lib/live-work-skill";
import { WorkGateStatusPanel, WorkGateSummaryBadge } from "./work-gate-status";

/**
 * WS05 —— `/skill?screen=work-catalog` Work Skill 目录屏（R8；契约束 `work-skill-meta` ui.md）。
 *
 * 接真实后端 `GET /skills/catalog` / `GET /skills/catalog/:skillId` / `.../readiness` /
 * `PATCH /admin/skills/catalog/:skillId`。本屏只画契约给出的字段：
 *   · 就绪性 unknown（E5）绝不显示为 ready，只做局部提示，其余字段照常；
 *   · 空态（E7）给清除筛选入口，不回退到无关结果；
 *   · 管理员入口只看服务端给的 `canManageChannel`（E9），不在前端复述权限规则。
 */

const CHANNEL_MESSAGE_KEYS: Record<WorkSkillChannel, MessageKey> = {
  candidate: "bilingualR13R14.workCatalog.channelCandidate",
  verified: "bilingualR13R14.workCatalog.channelVerified",
  deprecated: "bilingualR13R14.workCatalog.channelDeprecated",
};
const CHANNEL_TONE = { candidate: "primary", verified: "success", deprecated: "danger" } as const;
const RISK_MESSAGE_KEYS = {
  low: "bilingualR13R14.workCatalog.riskLow",
  medium: "bilingualR13R14.workCatalog.riskMedium",
  high: "bilingualR13R14.workCatalog.riskHigh",
} as const;

type ChannelFilter = "candidate" | "verified" | null;

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      items: readonly WorkSkillCatalogItem[];
      nextCursor: string | null;
      loadingMore: boolean;
      moreError: string | null;
    };

/** 搜索框防抖（毫秒）：避免每个按键都打一次全文检索端点。 */
export const WORK_CATALOG_SEARCH_DEBOUNCE_MS = 250;
/** 领域选项种子最多翻页数（防服务端 cursor 异常时死循环）。 */
const DOMAIN_SEED_MAX_PAGES = 20;

function hashSkillId(): string | null {
  if (typeof window === "undefined") return null;
  const h = decodeURIComponent(window.location.hash.replace(/^#/, "")).trim();
  return h ? h : null;
}

/**
 * WS05 错误码 → 人话（单源；契约闭集 `WorkSkillImportError` | `WorkSkillCatalogError`）。
 * 漏一个编译不过——不落回原始 reasonCode 上屏，见 .harness/scripts/lint-user-facing-error-text.mjs。
 */
type WorkSkillErrorCode =
  | z.infer<typeof workSkillMeta.WorkSkillImportError>
  | z.infer<typeof workSkillMeta.WorkSkillCatalogError>;
const WORK_SKILL_ERROR_KEYS: Record<WorkSkillErrorCode, MessageKey> = {
  WORK_SKILL_MANIFEST_INVALID: "bilingualR13R14.workCatalog.err.WORK_SKILL_MANIFEST_INVALID",
  WORK_SKILL_CAPABILITY_UNREGISTERED: "bilingualR13R14.workCatalog.err.WORK_SKILL_CAPABILITY_UNREGISTERED",
  WORK_SKILL_PROVENANCE_LICENSE_MISSING: "bilingualR13R14.workCatalog.err.WORK_SKILL_PROVENANCE_LICENSE_MISSING",
  WORK_SKILL_STABLE_ID_CONFLICT: "bilingualR13R14.workCatalog.err.WORK_SKILL_STABLE_ID_CONFLICT",
  UNAUTHENTICATED: "bilingualR13R14.workCatalog.err.UNAUTHENTICATED",
  WORK_SKILL_NOT_FOUND: "bilingualR13R14.workCatalog.err.WORK_SKILL_NOT_FOUND",
  WORK_SKILL_ADMIN_REQUIRED: "bilingualR13R14.workCatalog.err.WORK_SKILL_ADMIN_REQUIRED",
  WORK_SKILL_CHANNEL_TRANSITION_INVALID: "bilingualR13R14.workCatalog.err.WORK_SKILL_CHANNEL_TRANSITION_INVALID",
  WORK_SKILL_SUCCESSOR_INVALID: "bilingualR13R14.workCatalog.err.WORK_SKILL_SUCCESSOR_INVALID",
  WORK_SKILL_IDEMPOTENCY_CONFLICT: "bilingualR13R14.workCatalog.err.WORK_SKILL_IDEMPOTENCY_CONFLICT",
  VALIDATION_FAILED: "bilingualR13R14.workCatalog.err.VALIDATION_FAILED",
};

function errorText(e: unknown, locale: Locale = "zh-CN"): string {
  if (e instanceof ApiError) {
    const key = e.reasonCode ? WORK_SKILL_ERROR_KEYS[e.reasonCode as WorkSkillErrorCode] : undefined;
    return key
      ? translate(locale, key)
      : translate(locale, "bilingualR13R14.workCatalog.err.httpFallback", { status: e.status });
  }
  return e instanceof Error ? e.message : translate(locale, "bilingualR13R14.workCatalog.err.unknown");
}

function workSkillLocalizedTitle(
  item: Pick<WorkSkillCatalogItem, "name" | "stableId" | "display">,
  locale: Locale,
): string {
  const matchingDisplay =
    item.display?.requestedLocale === locale ? item.display : locale === "zh-CN" ? item.display : undefined;
  const fallback =
    locale === "en" &&
    (item.name === item.stableId || item.name === WORK_SKILL_NAMES[item.stableId])
      ? workSkillDisplayName(item.stableId, "en") ?? item.name
      : item.name;
  return localizedText(matchingDisplay, "name", fallback);
}

export function WorkCatalogReadinessBadge({ readiness }: { readiness: WorkSkillCatalogItem["readiness"] }) {
  const { t } = useI18n();
  if (readiness.overall === "ready")
    return <Badge tone="success" data-testid="work-catalog-readiness-badge">{t("bilingualR13R14.workCatalog.readinessReady")}</Badge>;
  if (readiness.overall === "not_ready")
    return (
      <Badge tone="warning" data-testid="work-catalog-readiness-badge">
        {t("bilingualR13R14.workCatalog.readinessMissing", { count: readiness.missingRequired ?? 0 })}
      </Badge>
    );
  return (
    <span className="inline-flex items-center gap-1">
      <Badge tone="outline" data-testid="work-catalog-readiness-badge">{t("bilingualR13R14.workCatalog.readinessUnknown")}</Badge>
      <span data-testid="work-catalog-readiness-unknown" className="text-11 text-muted-foreground">
        {t("bilingualR13R14.workCatalog.readinessUnconfirmed")}
      </span>
    </span>
  );
}

export function WorkSkillCatalog() {
  const { session } = useSession();
  const { t } = useI18n();
  if (!session?.currentOrgId) {
    return (
      <div
        data-testid="work-catalog-signed-out"
        className="rounded-lg border border-dashed border-border py-10 text-center text-12 text-muted-foreground"
      >
        {t("bilingualR13R14.workCatalog.signedOut")}
      </div>
    );
  }
  return <CatalogScreen />;
}

function CatalogScreen() {
  const { locale, t } = useI18n();
  const [domain, setDomain] = React.useState<string>("");
  const [channel, setChannel] = React.useState<ChannelFilter>(null);
  const [includeDeprecated, setIncludeDeprecated] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [debouncedQ, setDebouncedQ] = React.useState("");
  const [state, setState] = React.useState<ListState>({ status: "loading" });
  const [domains, setDomains] = React.useState<readonly string[]>([]);
  const [selected, setSelected] = React.useState<string | null>(() => hashSkillId());
  const generation = React.useRef(0);

  const mergeDomains = React.useCallback((items: readonly WorkSkillCatalogItem[]) => {
    setDomains((prev) => {
      const next = Array.from(new Set([...prev, ...items.map((i) => i.domain)])).sort();
      return next.length === prev.length ? prev : next;
    });
  }, []);

  React.useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), WORK_CATALOG_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [q]);

  // 后继链接 / 外部深链以 `#<skillId>` 指向某个 Skill：hash 变化即打开对应抽屉。
  React.useEffect(() => {
    const onHash = () => {
      const id = hashSkillId();
      if (id) setSelected(id);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const openSkill = React.useCallback((skillId: string) => {
    setSelected(skillId);
    if (typeof window !== "undefined" && window.history?.replaceState) {
      window.history.replaceState(null, "", `#${encodeURIComponent(skillId)}`);
    }
  }, []);

  const query = React.useMemo(
    () => ({ domain: domain || undefined, channel: channel ?? undefined, q: debouncedQ, includeDeprecated, locale }),
    [domain, channel, debouncedQ, includeDeprecated, locale],
  );

  const load = React.useCallback(async () => {
    const request = ++generation.current;
    setState({ status: "loading" });
    try {
      const out = await listWorkSkillCatalog(query);
      if (request !== generation.current) return;
      setState({ status: "ready", items: out.items, nextCursor: out.nextCursor, loadingMore: false, moreError: null });
      mergeDomains(out.items);
    } catch (e) {
      if (request !== generation.current) return;
      setState({ status: "error", message: errorText(e, locale) });
    }
  }, [query, mergeDomains, locale]);

  const loadMore = React.useCallback(async () => {
    if (state.status !== "ready" || !state.nextCursor || state.loadingMore) return;
    const request = generation.current;
    const cursor = state.nextCursor;
    setState({ ...state, loadingMore: true, moreError: null });
    try {
      const out = await listWorkSkillCatalog({ ...query, cursor });
      if (request !== generation.current) return;
      setState((prev) =>
        prev.status === "ready"
          ? { status: "ready", items: [...prev.items, ...out.items], nextCursor: out.nextCursor, loadingMore: false, moreError: null }
          : prev,
      );
      mergeDomains(out.items);
    } catch (e) {
      if (request !== generation.current) return;
      setState((prev) => (prev.status === "ready" ? { ...prev, loadingMore: false, moreError: errorText(e, locale) } : prev));
    }
  }, [state, query, mergeDomains, locale]);

  React.useEffect(() => {
    void load();
  }, [load]);

  // 领域选项来自不带筛选的全量翻页（含已废弃），而非当前筛选后的第一页。
  React.useEffect(() => {
    let alive = true;
    void (async () => {
      let cursor: string | undefined;
      for (let page = 0; page < DOMAIN_SEED_MAX_PAGES && alive; page++) {
        try {
          const out = await listWorkSkillCatalog({ includeDeprecated: true, cursor });
          if (!alive) return;
          mergeDomains(out.items);
          if (!out.nextCursor) return;
          cursor = out.nextCursor;
        } catch {
          return; // 种子失败不影响主列表；选项仍会随已加载页累积。
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [mergeDomains]);

  const clearFilters = () => {
    setDomain("");
    setChannel(null);
    setIncludeDeprecated(false);
    setQ("");
    setDebouncedQ("");
  };

  return (
    <div data-testid="work-catalog-screen" className="flex h-full min-h-0 gap-4">
      <aside className="flex w-48 shrink-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="work-catalog-domain">{t("bilingualR13R14.workCatalog.domainLabel")}</Label>
          <select
            id="work-catalog-domain"
            data-testid="work-catalog-domain-filter"
            className="rounded-control border border-border bg-background px-2 py-1 text-12"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
          >
            <option value="">{t("bilingualR13R14.workCatalog.allDomains")}</option>
            {domains.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-12 font-medium">{t("bilingualR13R14.workCatalog.channelLabel")}</span>
          {(["candidate", "verified"] as const).map((c) => (
            <Button
              key={c}
              size="sm"
              variant={channel === c ? "primary" : "outline"}
              data-testid={`work-catalog-channel-${c}`}
              aria-pressed={channel === c}
              onClick={() => setChannel(channel === c ? null : c)}
            >
              {t(CHANNEL_MESSAGE_KEYS[c])}
            </Button>
          ))}
        </div>
        <Checkbox
          data-testid="work-catalog-include-deprecated"
          checked={includeDeprecated}
          onChange={(e) => setIncludeDeprecated(e.target.checked)}
          label={t("bilingualR13R14.workCatalog.includeDeprecated")}
        />
      </aside>

      <section className="flex min-w-0 flex-1 flex-col gap-3">
        <Input
          data-testid="work-catalog-search"
          placeholder={t("bilingualR13R14.workCatalog.searchPlaceholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {state.status === "loading" && (
          <div data-testid="work-catalog-state-loading" className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-control bg-muted" />
            ))}
          </div>
        )}
        {state.status === "error" && (
          <div data-testid="work-catalog-state-error" className="flex items-center gap-3 text-12 text-destructive">
            {t("bilingualR13R14.workCatalog.loadFailed", { message: state.message })}
            <Button size="sm" variant="outline" onClick={() => void load()}>{t("bilingualR13R14.common.retry")}</Button>
          </div>
        )}
        {state.status === "ready" && state.items.length === 0 && (
          <div
            data-testid="work-catalog-state-empty"
            className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-10 text-12 text-muted-foreground"
          >
            {t("bilingualR13R14.workCatalog.empty")}
            <Button size="sm" variant="outline" data-testid="work-catalog-clear-filters" onClick={clearFilters}>
              {t("bilingualR13R14.workCatalog.clearFilters")}
            </Button>
          </div>
        )}
        {state.status === "ready" && state.items.length > 0 && (
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {state.items.map((item) => (
              <li key={item.skillId}>
                <ResourceCard
                  testId={`work-catalog-row-${item.stableId}`}
                  onClick={() => openSkill(item.skillId)}
                  {...capabilityCardSpec("skill", { title: workSkillLocalizedTitle(item, locale), titleTestId: "work-catalog-row-title", description: item.domain })}
                />
              </li>
            ))}
          </ul>
        )}
        {state.status === "ready" && state.nextCursor && (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              data-testid="work-catalog-load-more"
              disabled={state.loadingMore}
              onClick={() => void loadMore()}
            >
              {state.loadingMore ? t("bilingualR13R14.common.loading") : t("bilingualR13R14.workCatalog.loadMore")}
            </Button>
            {state.moreError && (
              <span data-testid="work-catalog-load-more-error" className="text-12 text-destructive">
                {t("bilingualR13R14.workCatalog.loadMoreFailed", { message: state.moreError })}
              </span>
            )}
          </div>
        )}
      </section>

      {selected && (
        <SkillDetailDrawer
          key={selected}
          skillId={selected}
          onClose={() => setSelected(null)}
          onChanged={() => void load()}
          onOpenSkill={openSkill}
        />
      )}
    </div>
  );
}

type DetailState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; detail: WorkSkillCatalogDetail };

type ReadinessState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; readiness: WorkSkillReadiness };

const DEP_STATE_MESSAGE_KEYS = {
  satisfied: "bilingualR13R14.workCatalog.depSatisfied",
  missing: "bilingualR13R14.workCatalog.depMissing",
  denied: "bilingualR13R14.workCatalog.depDenied",
  unknown: "bilingualR13R14.workCatalog.depUnknown",
} as const;

const READINESS_REASON_KEYS: Record<string, MessageKey> = {
  OK: "bilingualR13R14.workCatalog.reason.OK",
  CATEGORY_UNREGISTERED: "bilingualR13R14.workCatalog.reason.CATEGORY_UNREGISTERED",
  NO_ENABLED_TOOL: "bilingualR13R14.workCatalog.reason.NO_ENABLED_TOOL",
  GRANT_DENIED: "bilingualR13R14.workCatalog.reason.GRANT_DENIED",
  GRANT_LOOKUP_FAILED: "bilingualR13R14.workCatalog.reason.GRANT_LOOKUP_FAILED",
};

function readinessReasonLabel(reasonCode: string, locale: Locale): string {
  const key = READINESS_REASON_KEYS[reasonCode] ?? "bilingualR13R14.workCatalog.reason.fallback";
  return translate(locale, key);
}

function SkillDetailDrawer({
  skillId, onClose, onChanged, onOpenSkill,
}: { skillId: string; onClose: () => void; onChanged: () => void; onOpenSkill: (skillId: string) => void }) {
  const { locale, t } = useI18n();
  const [detail, setDetail] = React.useState<DetailState>({ status: "loading" });
  const [readiness, setReadiness] = React.useState<ReadinessState>({ status: "loading" });
  const detailGen = React.useRef(0);
  const readinessGen = React.useRef(0);

  const loadDetail = React.useCallback(async () => {
    const request = ++detailGen.current;
    try {
      const d = await getWorkSkillCatalogEntry(skillId, locale);
      if (request === detailGen.current) setDetail({ status: "ready", detail: d });
    } catch (e) {
      if (request === detailGen.current) setDetail({ status: "error", message: errorText(e, locale) });
    }
  }, [skillId, locale]);

  const loadReadiness = React.useCallback(async () => {
    const request = ++readinessGen.current;
    try {
      const r = await getWorkSkillReadiness(skillId);
      if (request === readinessGen.current) setReadiness({ status: "ready", readiness: r });
    } catch (e) {
      if (request === readinessGen.current) setReadiness({ status: "error", message: errorText(e, locale) });
    }
  }, [skillId, locale]);

  React.useEffect(() => {
    void loadDetail();
    void loadReadiness();
    return () => {
      // 卸载 / 切换 skill 后作废在途请求，避免旧结果写回。
      // 这里只做单调自增、不读取"当前"值做判断，ref 在 effect 触发时是否已变化不影响正确性。
      // eslint-disable-next-line react-hooks/exhaustive-deps
      detailGen.current++;
      // eslint-disable-next-line react-hooks/exhaustive-deps
      readinessGen.current++;
    };
  }, [loadDetail, loadReadiness]);

  return (
    <aside
      data-testid="work-skill-detail"
      className="flex w-96 shrink-0 flex-col gap-4 overflow-y-auto border-l border-border bg-card p-4 text-12"
    >
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" onClick={onClose}>{t("bilingualR13R14.common.close")}</Button>
      </div>
      {detail.status === "loading" && <p className="text-muted-foreground">{t("bilingualR13R14.common.loading")}</p>}
      {detail.status === "error" && <p className="text-destructive">{t("bilingualR13R14.workCatalog.detailReadFailed", { message: detail.message })}</p>}
      {detail.status === "ready" && (
        <DetailBody
          detail={detail.detail}
          readiness={readiness}
          onOpenSkill={onOpenSkill}
          onChanged={() => {
            void loadDetail();
            void loadReadiness();
            onChanged();
          }}
        />
      )}
    </aside>
  );
}

function DepList({
  testid, categories, readiness, optional,
}: {
  testid: string;
  categories: readonly string[];
  readiness: ReadinessState;
  optional: boolean;
}) {
  const { locale, t } = useI18n();
  const ready = readiness.status === "ready" ? readiness.readiness : null;
  const items = ready?.items ?? [];
  return (
    <ul data-testid={testid} className="flex flex-col gap-1.5">
      {categories.length === 0 && <li className="text-muted-foreground">{t("bilingualR13R14.workCatalog.none")}</li>}
      {categories.map((c) => {
        const item = items.find((i) => i.category === c);
        const st = item?.state ?? "unknown";
        return (
          <li key={c} className="flex items-start justify-between gap-2 rounded-control border border-border/60 px-2 py-1.5">
            <div>
              <p>{c}</p>
              {item && item.reasonCode !== "OK" && (
                <div className="text-11 text-muted-foreground">
                  <p>
                    {optional && st !== "satisfied" ? t("bilingualR13R14.workCatalog.optionalDegraded") : ""}
                    {readinessReasonLabel(item.reasonCode, locale)}
                    {item.grantHref && ready && (
                      <a className="ml-1 underline" href={`${item.grantHref}&skillId=${encodeURIComponent(ready.skillId)}`}>{t("bilingualR13R14.workCatalog.viewTools")}</a>
                    )}
                  </p>
                  <details className="mt-0.5">
                    <summary className="cursor-pointer select-none">{t("bilingualR13R14.workCatalog.details")}</summary>
                    <span className="ml-1">{item.reasonCode}</span>
                  </details>
                </div>
              )}
            </div>
            <Badge tone={st === "satisfied" ? "success" : st === "unknown" ? "outline" : "warning"}>
              {t(DEP_STATE_MESSAGE_KEYS[st])}
            </Badge>
          </li>
        );
      })}
    </ul>
  );
}

function DetailBody({
  detail, readiness, onChanged, onOpenSkill,
}: {
  detail: WorkSkillCatalogDetail;
  readiness: ReadinessState;
  onChanged: () => void;
  onOpenSkill: (skillId: string) => void;
}) {
  const { locale, t } = useI18n();
  const m = detail.manifest;
  const readinessUnknown =
    readiness.status === "error" || (readiness.status === "ready" && readiness.readiness.overall === "unknown");
  const matchingDisplay =
    detail.display?.requestedLocale === locale ? detail.display : locale === "zh-CN" ? detail.display : undefined;
  const sep = locale === "en" ? ", " : "、";
  return (
    <>
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h2 className="text-14 font-bold">{workSkillLocalizedTitle(detail, locale)}</h2>
          <Badge tone={CHANNEL_TONE[detail.channel]}>{t(CHANNEL_MESSAGE_KEYS[detail.channel])}</Badge>
        </div>
        <p className="text-11 text-muted-foreground">
          {detail.stableId} · {detail.domain} · {t(RISK_MESSAGE_KEYS[detail.riskClass])} · {detail.currentVersionLabel}
        </p>
        <p className="text-muted-foreground">{localizedText(matchingDisplay, "summary", detail.description)}</p>
      </header>

      {readinessUnknown && (
        <p data-testid="work-skill-detail-readiness-unknown" className="rounded-control bg-muted px-2 py-1 text-muted-foreground">
          {t("bilingualR13R14.workCatalog.detailReadinessUnknown")}
        </p>
      )}

      <section className="flex flex-col gap-1">
        <h3 className="font-medium">{t("bilingualR13R14.workCatalog.requiredDeps")}</h3>
        <DepList testid="work-skill-deps-required" categories={m.dependencies.required} readiness={readiness} optional={false} />
      </section>
      <section className="flex flex-col gap-1">
        <h3 className="font-medium">{t("bilingualR13R14.workCatalog.optionalDeps")}</h3>
        <DepList testid="work-skill-deps-optional" categories={m.dependencies.optional} readiness={readiness} optional />
      </section>

      <section className="flex flex-col gap-1">
        <h3 className="font-medium">{t("bilingualR13R14.workCatalog.provenance")}</h3>
        <table data-testid="work-skill-provenance" className="w-full text-11">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th>repo</th><th>path</th><th>commit</th><th>license</th>
            </tr>
          </thead>
          <tbody>
            {m.provenance.map((p) => (
              <tr key={`${p.repo}/${p.path}@${p.commit}`}>
                <td>{p.repo}</td><td>{p.path}</td><td>{p.commit.slice(0, 7)}</td><td>{p.license}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="flex flex-col gap-1" data-testid="work-skill-locales">
        <h3 className="font-medium">{t("bilingualR13R14.workCatalog.localesHeading")}</h3>
        <p>{t("bilingualR13R14.workCatalog.localesBody", { locales: m.locales.join(sep), jurisdictions: m.jurisdictions.join(sep) })}</p>
      </section>

      <WorkGateStatusPanel skillId={detail.skillId} />

      <section className="flex flex-col gap-1">
        <h3 className="font-medium">{t("bilingualR13R14.workCatalog.versionsHeading")}</h3>
        <ul data-testid="work-skill-versions">
          {detail.versions.map((v) => (
            <li key={v.skillVersionId}>
              {v.semanticLabel}
              {v.current ? t("bilingualR13R14.workCatalog.currentSuffix") : ""}
            </li>
          ))}
        </ul>
      </section>

      {detail.successor && (
        <p data-testid="work-skill-successor">
          {t("bilingualR13R14.workCatalog.successorPrefix")}
          <a
            className="underline"
            data-testid="work-skill-successor-link"
            href={`?screen=work-catalog#${encodeURIComponent(detail.successor.skillId)}`}
            onClick={(e) => {
              e.preventDefault();
              if (detail.successor) onOpenSkill(detail.successor.skillId);
            }}
          >
            {t("bilingualR13R14.workCatalog.successorLink", { name: detail.successor.name, stableId: detail.successor.stableId })}
          </a>
        </p>
      )}

      {detail.canManageChannel && (
        <AdminActions
          key={`${detail.skillId}:${detail.channel}:${detail.successorSkillId ?? ""}`}
          detail={detail}
          onChanged={onChanged}
        />
      )}
      {detail.canManageChannel && <EntityLocalizationPanel key={detail.skillId} kind="skill" entityId={detail.skillId} onSaved={onChanged} />}
    </>
  );
}

function AdminActions({ detail, onChanged }: { detail: WorkSkillCatalogDetail; onChanged: () => void }) {
  const { locale, t } = useI18n();
  const allowed = WORK_SKILL_CHANNEL_TRANSITIONS[detail.channel];
  const [target, setTarget] = React.useState<WorkSkillChannel | "">(allowed[0] ?? "");
  const [evidence, setEvidence] = React.useState("");
  const [successor, setSuccessor] = React.useState(detail.successorSkillId ?? "");
  const [message, setMessage] = React.useState<string | null>(null);
  const evidenceMissing = target === "verified" && evidence.trim() === "";

  async function submit(change: { channel?: WorkSkillChannel; successorSkillId?: string | null }) {
    setMessage(null);
    try {
      await updateWorkSkillCatalogEntry(detail.skillId, {
        expectedChannel: detail.channel,
        ...change,
        ...(change.channel === "verified" && evidence.trim() ? { gateEvidenceRef: evidence.trim() } : {}),
        idempotencyKey: window.crypto.randomUUID(),
      });
      setMessage(t("bilingualR13R14.workCatalog.saved"));
      onChanged();
    } catch (e) {
      setMessage(t("bilingualR13R14.workCatalog.saveFailed", { message: errorText(e, locale) }));
    }
  }

  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3">
      <h3 className="font-medium">{t("bilingualR13R14.workCatalog.manageHeading")}</h3>
      {allowed.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t("bilingualR13R14.workCatalog.targetChannelAria")}
            className="rounded-control border border-border bg-background px-2 py-1"
            value={target}
            onChange={(e) => setTarget(e.target.value as WorkSkillChannel)}
          >
            {allowed.map((c) => (
              <option key={c} value={c}>{t(CHANNEL_MESSAGE_KEYS[c])}</option>
            ))}
          </select>
          {target === "verified" && (
            <Input
              data-testid="work-skill-gate-evidence"
              placeholder={t("bilingualR13R14.workCatalog.gateEvidencePlaceholder")}
              aria-required
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
            />
          )}
          {evidenceMissing && (
            <span data-testid="work-skill-gate-evidence-required" className="text-11 text-destructive">
              {t("bilingualR13R14.workCatalog.gateEvidenceRequired")}
            </span>
          )}
          <Button
            size="sm"
            data-testid="work-skill-change-channel"
            disabled={target === "" || evidenceMissing}
            onClick={() => target !== "" && !evidenceMissing && void submit({ channel: target })}
          >
            {t("bilingualR13R14.workCatalog.changeChannel")}
          </Button>
        </div>
      )}
      <div className="flex items-center gap-2">
        <Input placeholder={t("bilingualR13R14.workCatalog.successorPlaceholder")} value={successor} onChange={(e) => setSuccessor(e.target.value)} />
        <Button
          size="sm"
          variant="outline"
          data-testid="work-skill-set-successor"
          onClick={() => void submit({ successorSkillId: successor.trim() || null })}
        >
          {t("bilingualR13R14.workCatalog.setSuccessor")}
        </Button>
      </div>
      {message && <p className="text-11 text-muted-foreground">{message}</p>}
    </section>
  );
}

"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { Locale } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/messages";
import { projectEvidenceKindLabel } from "@/lib/i18n/project-evidence-copy";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionTitle } from "./parts";
import { ApiError, getStoredSessionToken } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import {
  getProjectEvidence,
  listProjectEvidence,
  PROJECT_EVIDENCE_SOURCE_KINDS,
  PROJECT_EVIDENCE_TO_AI_SOURCE,
  type ListProjectEvidenceOut,
  type ProjectEvidenceItem,
  type ProjectEvidenceSourceKind,
} from "@/lib/live-project-evidence";
import { getProjectAiSettings, type ProjectAiSourceKind } from "@/lib/live-project-ai-settings";
import { cn } from "@/lib/utils";

/**
 * 研究洞察 › 来源（项目中枢 B3-T1，#4495）——本项目证据库的真实列表。
 *
 * 读：`listProjectEvidence(projectId, { sourceKind?, cursor? })`，服务端按项目成员校验（观察者也可读；非成员
 *     403 `NO_PROJECT_ROLE`，这里如实显示）。每条显示来源标签 / 摘录 / 说话人 / 材料标题；按来源筛选的 chips
 *     用 `countsBySource` 标数（六类含 0，服务端给的，不在这里数）。
 * 「已关闭」：设置页「AI 权限」（`getProjectAiSettings`）关掉的开关，经契约 `PROJECT_EVIDENCE_TO_AI_SOURCE`
 *     投影到证据来源——被关掉的来源在 chip 与条目上标「已关闭」（证据还在库里，只是不进项目大脑）。
 *     AI 权限读不到（非 lead 的 403 / 网络失败）⇒ 不标，也不当成错误：它只是个附加标记。
 * 分页：`nextCursor` 非空时给「加载更多」，追加到已列出的条目后面。
 */
const PAGE_SIZE = 50;

export function ProjectEvidenceSection({ projectId, evidenceId }: { projectId: string; evidenceId?: string }) {
  return <EvidenceList key={projectId} projectId={projectId} evidenceId={evidenceId} />;
}

function EvidenceList({ projectId, evidenceId }: { projectId: string; evidenceId?: string }) {
  const { locale, t } = useI18n();
  const [filter, setFilter] = React.useState<ProjectEvidenceSourceKind | "all">("all");
  const [page, setPage] = React.useState<ListProjectEvidenceOut | null>(null);
  const [items, setItems] = React.useState<ProjectEvidenceItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [signedIn, setSignedIn] = React.useState(true);
  const [more, setMore] = React.useState(false);
  const [error, setError] = React.useState<{ cause: unknown; cursor?: string } | null>(null);
  const [allowed, setAllowed] = React.useState<ReadonlySet<ProjectAiSourceKind> | null>(null);
  const request = React.useRef<AbortController | null>(null);

  const fetchPage = React.useCallback(async (cursor?: string) => {
    const token = getStoredSessionToken();
    setSignedIn(Boolean(token));
    if (!token) { setLoading(false); return; }

    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(cursor === undefined);
    setMore(cursor !== undefined);
    setError(null);
    try {
      const out = await listProjectEvidence({
        projectId, limit: PAGE_SIZE, cursor, sourceKind: filter === "all" ? undefined : filter,
      }, controller.signal);
      if (controller.signal.aborted) return;
      setPage(out);
      setItems((previous) => cursor === undefined ? [...out.items] : [...previous, ...out.items]);
    } catch (cause) {
      if (!controller.signal.aborted) setError({ cause, cursor });
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setMore(false);
      }
    }
  }, [projectId, filter]);

  React.useEffect(() => {
    void fetchPage();
    return () => request.current?.abort();
  }, [fetchPage]);

  React.useEffect(() => {
    if (!getStoredSessionToken()) return;
    let alive = true;
    getProjectAiSettings(projectId)
      .then((s) => { if (alive) setAllowed(new Set(s.allowedSources)); })
      .catch(() => { if (alive) setAllowed(null); });
    return () => { alive = false; };
  }, [projectId]);

  function selectFilter(next: typeof filter) {
    if (next === filter) return;
    request.current?.abort();
    setItems([]);
    setLoading(true);
    setError(null);
    setFilter(next);
  }

  const isOff = (kind: ProjectEvidenceSourceKind): boolean => allowed !== null && !allowed.has(PROJECT_EVIDENCE_TO_AI_SOURCE[kind]);
  const total = page === null ? 0 : Object.values(page.countsBySource).reduce((a, b) => a + b, 0);

  const filteredTotal = filter === "all" ? total : (page?.countsBySource[filter] ?? 0);
  const rows = { locale, isOff };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-6" data-testid="project-evidence">
      <SectionTitle meta={t("projectBrain.evidenceDescription")} className="mb-0">{t("projectBrain.sources")}</SectionTitle>

      {evidenceId && signedIn ? <ReferencedEvidence key={evidenceId} projectId={projectId} evidenceId={evidenceId} {...rows} /> : null}

      {signedIn && page !== null && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="project-evidence-filters">
          <FilterChip active={filter === "all"} onClick={() => selectFilter("all")} testId="project-evidence-filter-all">
            {t("projectBrain.all")} {total}
          </FilterChip>
          {PROJECT_EVIDENCE_SOURCE_KINDS.map((k) => (
            <FilterChip key={k} active={filter === k} onClick={() => selectFilter(k)} testId={`project-evidence-filter-${k}`} off={isOff(k)}>
              {projectEvidenceKindLabel(k, locale)} {page.countsBySource[k]}
              {isOff(k) ? <span className="ml-1 opacity-80">· {t("projectBrain.closed")}</span> : null}
            </FilterChip>
          ))}
        </div>
      )}

      {error !== null ? (
        <div className="flex items-center gap-2 rounded-md border border-border bg-panel px-3 py-2">
          <p role="alert" className="flex-1 text-12 text-destructive" data-testid="project-evidence-error">{describeFailure(error.cause, locale)}</p>
          <Button size="xs" variant="outline" onClick={() => void fetchPage(error.cursor)} data-testid="project-evidence-retry">{t("ui.retry")}</Button>
        </div>
      ) : null}

      {error !== null && error.cursor === undefined ? null : (
        <Card aria-busy={loading || more}>
          {!signedIn ? (
            <p className="p-4 text-12 text-muted-foreground">{t("projectBrain.signIn")}</p>
          ) : loading ? (
            <p role="status" className="p-4 text-12 text-muted-foreground" data-testid="project-evidence-loading">{t("projectBrain.evidenceLoading")}</p>
          ) : total === 0 ? (
            <p className="p-4 text-12 leading-relaxed text-muted-foreground" data-testid="project-evidence-empty">
              {t("projectBrain.evidenceEmpty")}
            </p>
          ) : items.length === 0 ? (
            <p className="p-4 text-12 text-muted-foreground" data-testid="project-evidence-filtered-empty">{t("projectBrain.evidenceFilteredEmpty")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border px-3.5" data-testid="project-evidence-list">
              {items.map((item) => <EvidenceRow key={item.id} item={item} {...rows} />)}
            </ul>
          )}
        </Card>
      )}

      {signedIn && items.length > 0 ? (
        <p role="status" className="text-12 text-muted-foreground">
          {t("projectBrain.evidenceProgress", { shown: items.length, total: filteredTotal })}
        </p>
      ) : null}
      {!loading && error === null && page?.nextCursor != null && (
        <Button size="sm" variant="outline" disabled={more} onClick={() => void fetchPage(page.nextCursor ?? undefined)} data-testid="project-evidence-more">
          {more ? t("projectBrain.loading") : t("projectBrain.loadMore")}
        </Button>
      )}
    </div>
  );
}

type EvidenceRowContext = { locale: Locale; isOff: (kind: ProjectEvidenceSourceKind) => boolean };

function ReferencedEvidence({ projectId, evidenceId, ...rowContext }: EvidenceRowContext & { projectId: string; evidenceId: string }) {
  const { t } = useI18n();
  const [result, setResult] = React.useState<ProjectEvidenceItem | { cause: unknown } | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  const section = React.useRef<HTMLElement>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    getProjectEvidence({ projectId, evidenceId }, controller.signal).then(
      (item) => { if (!controller.signal.aborted) setResult(item); },
      (cause: unknown) => { if (!controller.signal.aborted) setResult({ cause }); },
    );
    section.current?.focus();
    return () => controller.abort();
  }, [projectId, evidenceId, attempt]);

  return (
    <section ref={section} tabIndex={-1} aria-label={t("projectBrain.evidenceReferenced")} data-testid="project-evidence-reference">
      <h3 className="mb-2 text-13 font-medium">{t("projectBrain.evidenceReferenced")}</h3>
      <Card>
        {result === null ? (
          <p role="status" className="p-4 text-12">{t("projectBrain.evidenceLoading")}</p>
        ) : "cause" in result ? (
          <div className="flex items-center justify-between gap-2 p-4">
            <p role="alert" className="text-12">{describeFailure(result.cause, rowContext.locale)}</p>
            <Button size="xs" variant="outline" onClick={() => { setResult(null); setAttempt(attempt + 1); }}>{t("ui.retry")}</Button>
          </div>
        ) : (
          <ul className="px-3.5"><EvidenceRow item={result} testId="project-evidence-reference-item" {...rowContext} /></ul>
        )}
      </Card>
    </section>
  );
}

function EvidenceRow({ item, locale, isOff, testId = `project-evidence-${item.id}` }: EvidenceRowContext & { item: ProjectEvidenceItem; testId?: string }) {
  const { t } = useI18n();
  const off = isOff(item.sourceKind);
  const speaker = item.speakerLabel?.trim() || (item.sourceKind === "survey_response"
    ? t("projectBrain.anonymousRespondent")
    : item.sourceKind === "interview_segment" || item.sourceKind === "transcript_segment"
      ? t("projectBrain.unknownSpeaker")
      : null);
  return (
    <li className="flex flex-col gap-1 py-2.5 text-12" data-testid={testId} data-source-kind={item.sourceKind}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={off ? "outline" : "primary"}>{projectEvidenceKindLabel(item.sourceKind, locale)}</Badge>
        {off ? <Badge tone="outline" data-testid={`${testId}-off`}>{t("projectBrain.closed")}</Badge> : null}
        {item.revoked ? <Badge tone="warning">{t("projectBrain.revoked")}</Badge> : null}
        <span className="min-w-0 flex-1 break-words text-11 text-muted-foreground">{item.resourceTitle}</span>
        <span className="shrink-0 font-mono text-11 text-muted-foreground">{formatLocator(item, locale)}</span>
      </div>
      <p className="break-words leading-relaxed" data-testid={`${testId}-excerpt`}>{item.excerpt}</p>
      {speaker !== null ? (
        <p className="text-11 text-muted-foreground" data-testid={`${testId}-speaker`}>{speaker}</p>
      ) : null}
    </li>
  );
}

/** 定位一句：题 / 段序号、时间、页码；消息类没有定位就空。 */
export function formatLocator(it: Pick<ProjectEvidenceItem, "locator" | "createdAt">, locale: Locale = "zh-CN"): string {
  const parts: string[] = [];
  if (it.locator.ordinal !== undefined) parts.push(`#${it.locator.ordinal}`);
  if (it.locator.page !== undefined) parts.push(translate(locale, "chatKnowledge.source.page", { page: it.locator.page }));
  if (it.locator.startMs !== undefined) parts.push(msToClock(it.locator.startMs) + (it.locator.endMs !== undefined ? `–${msToClock(it.locator.endMs)}` : ""));
  return parts.join(" · ");
}

function msToClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function describeFailure(e: unknown, locale: Locale = "zh-CN"): string {
  if (e instanceof ApiError) {
    if (e.reasonCode === "NO_PROJECT_ROLE") return translate(locale, "projectBrain.reason.noEvidenceRole");
    if (e.reasonCode === "EVIDENCE_NOT_FOUND" || e.status === 404) return translate(locale, "projectBrain.evidenceMissing");
    return httpFailureText(e.status, locale);
  }
  return translate(locale, "projectBrain.reason.loadFailed");
}

function FilterChip({ active, onClick, testId, off = false, children }: {
  active: boolean; onClick: () => void; testId: string; off?: boolean; children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      data-testid={testId}
      data-off={off ? "true" : undefined}
      className={cn(
        "rounded-sm border px-1.5 py-0.5 text-11 font-medium transition-colors hover:bg-muted",
        active ? "border-primary bg-primary text-primary-foreground hover:bg-primary-hover" : "border-border text-muted-foreground",
        off && !active ? "border-dashed" : undefined,
      )}
    >
      {children}
    </button>
  );
}

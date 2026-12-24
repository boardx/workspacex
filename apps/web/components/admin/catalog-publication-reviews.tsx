"use client";
import * as React from "react";
import { aiCatalogFailureText } from "@/lib/ai-catalog-failure";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CatalogLoadMore } from "./catalog-load-more";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import {
  listPublicationReviews,
  listSkillReviews,
  type SkillReviewPage,
  decidePublicationReview,
  type PublicationReview,
  type ReviewDecision,
  type ReviewAudit,
  type AiCatalogKind,
} from "@/lib/ai-catalog-admin";

export function CatalogReviewAudit({ audit }: { audit: ReviewAudit }) {
  const { locale, t } = useI18n();
  const timestamp = (value: string) => (
    <time dateTime={value}>{new Date(value).toLocaleString(locale)}</time>
  );
  return (
    <dl className="grid gap-x-4 gap-y-1 break-words text-13 sm:grid-cols-[auto_minmax(0,1fr)]">
      <dt>{t("aiCatalog.submittedAt")}</dt>
      <dd>{timestamp(audit.submittedAt)}</dd>
      {audit.reviewedBy && (
        <>
          <dt>{t("aiCatalog.reviewer")}</dt>
          <dd>{audit.reviewedBy}</dd>
        </>
      )}
      {audit.reviewedAt && (
        <>
          <dt>{t("aiCatalog.reviewedAt")}</dt>
          <dd>{timestamp(audit.reviewedAt)}</dd>
        </>
      )}
      {audit.rejectionReason && (
        <>
          <dt>{t("aiCatalog.rejectionReason")}</dt>
          <dd className="whitespace-pre-wrap break-words">
            {audit.rejectionReason}
          </dd>
        </>
      )}
    </dl>
  );
}

export function CatalogPublicationReviews({ kind }: { kind: AiCatalogKind }) {
  const { t } = useI18n();
  const [rows, setRows] = React.useState<PublicationReview[]>([]);
  const skill = kind === "skill";
  type Filter = PublicationReview["status"] | "all";
  const [status, setStatus] = React.useState<Filter>(skill ? "all" : "pending");
  const [counts, setCounts] = React.useState<SkillReviewPage["counts"] | null>(null);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const request = React.useRef(0);
  const invalidate = React.useCallback(() => { request.current++; }, []);
  const [busy, setBusy] = React.useState(true);
  const [query, setQuery] = React.useState("");
  const [notice, setNotice] = React.useState<ReviewDecision["decision"] | null>(null);
  const [error, setError] = React.useState<{ cause: unknown } | null>(null);
  const [reasons, setReasons] = React.useState<Record<string, string>>({});
  const [revision, setRevision] = React.useState(0);
  const search = skill ? query.trim() : "";
  const serverStatus = skill && status !== "all" ? status : undefined;
  const load = React.useCallback(async (after?: string) => {
    const id = ++request.current;
    setBusy(true);
    setError(null);
    try {
      if (!skill) {
        const value = await listPublicationReviews();
        if (id === request.current) setRows(value);
        return;
      }
      const page = await listSkillReviews({ status: serverStatus, search: search || undefined, cursor: after });
      if (id !== request.current) return;
      setCounts(page.counts);
      setRows(previous => {
        if (!after) return page.entries;
        const merged = new Map(previous.map(row => [row.id, row]));
        for (const row of page.entries) merged.set(row.id, row);
        return [...merged.values()];
      });
      setCursor(page.nextCursor === after ? null : page.nextCursor);
    } catch (cause) {
      if (id === request.current) setError({ cause });
    } finally {
      if (id === request.current) setBusy(false);
    }
  }, [skill, serverStatus, search]);
  React.useEffect(() => {
    setBusy(true);
    setRows([]);
    setCursor(null);
    setError(null);
    const timer = search ? window.setTimeout(() => void load(), 250) : undefined;
    if (!search) void load();
    return () => {
      invalidate();
      window.clearTimeout(timer);
    };
  }, [load, search, revision, invalidate]);
  async function decide(id: string, decision: ReviewDecision) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await decidePublicationReview(id, decision);
      setReasons((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      setNotice(decision.decision);
      setRows(current => current.filter(row => row.id !== id));
      setRevision(value => value + 1);
    } catch (cause) {
      setError({ cause });
      setBusy(false);
    }
  }
  const terms = query.trim().toLowerCase().normalize("NFKC").split(/\s+/u);
  const matches = skill ? rows : rows.filter(row => {
    if (row.kind !== kind) return false;
    const text = [row.definition.input.name, row.submittedBy, row.orgId, row.versionId, row.entityId]
      .join(" ").toLowerCase().normalize("NFKC");
    return terms.every(term => text.includes(term));
  });
  const filtered = skill ? rows : matches.filter(row => row.status === status);
  const states = ["pending", "approved", "rejected"] as const;
  const options: readonly Filter[] = skill ? ["all", ...states] : states;
  const count = (value: Filter) => {
    if (!skill) return matches.filter(row => row.status === value).length;
    if (!counts) return 0;
    return value === "all" ? counts.pending + counts.approved + counts.rejected : counts[value];
  };
  const label = (value: Filter) => t(value === "all" ? "aiCatalog.statuses"
    : value === "pending" ? "aiCatalog.pending" : value === "approved" ? "aiCatalog.approved" : "aiCatalog.returned");
  return (
    <section className="min-w-0 space-y-4" aria-busy={busy}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-24 font-semibold tracking-tight md:text-30">{t("aiCatalog.reviews")}</h1>
        <Button variant="outline" disabled={busy} onClick={() => setRevision(value => value + 1)}>{t("adminCommon.refresh")}</Button>
      </header>
      <Input aria-label={t("aiCatalog.reviewSearch")} placeholder={t("aiCatalog.reviewSearch")}
        type="search" maxLength={skill ? 500 : undefined} value={query} onChange={event => setQuery(event.target.value)} />
      <div className="flex flex-wrap gap-2">
        {options.map((value) => (
          <Button
            key={value}
            aria-pressed={value === status}
            variant={value === status ? "primary" : "outline"}
            size="sm"
            onClick={() => setStatus(value)}
          >
            {label(value)}
            <span aria-hidden className="tabular-nums">{count(value)}</span>
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert">
          {aiCatalogFailureText(error.cause, t)}{" "}
          <Button onClick={() => setRevision((value) => value + 1)}>
            {t("adminCommon.retry")}
          </Button>
        </p>
      )}
      {busy && !rows.length && <p role="status">{t("aiCatalog.reviewLoading")}</p>}
      {notice && <p role="status">{t(notice === "approve" ? "aiCatalog.reviewApproved" : "aiCatalog.reviewReturned")}</p>}
      {!error && !busy && !filtered.length && (
        <p className="rounded-card border border-dashed p-6 text-13 text-muted-foreground">
          {t(query.trim() ? "aiCatalog.noMatch" : "aiCatalog.reviewEmpty")}
        </p>
      )}
      {filtered.map((row) => (
        <article key={row.id} className="min-w-0 space-y-3 break-words rounded-card border p-4 text-13">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-16 font-semibold">{row.definition.input.name}</h3>
            {skill && <span className="rounded-control bg-muted px-2 py-1 text-12">{label(row.status)}</span>}
          </div>
          <p>{row.definition.input.description}</p>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-control bg-muted p-3" tabIndex={0}>
            {row.definition.kind === "agent"
              ? row.definition.input.instructions
              : row.definition.input.content}
          </pre>
          <dl className="grid gap-x-4 gap-y-1 break-all sm:grid-cols-[auto_minmax(0,1fr)]">
            <dt>{t("aiCatalog.submittedBy")}</dt><dd>{row.submittedBy}</dd>
            <dt>{t("aiCatalog.source")}</dt><dd>{row.orgId}</dd>
            <dt>{t("aiCatalog.id")}</dt><dd>{row.entityId}</dd>
            <dt>{t("aiCatalog.version")}</dt><dd>{row.versionId}</dd>
          </dl>
          <CatalogReviewAudit audit={row} />
          {row.status === "pending" && (
            <label className="block space-y-1 text-13">
              {t("aiCatalog.rejectHelp")}
              <Textarea
                aria-label={t("aiCatalog.reviewReason")}
                disabled={busy}
                value={reasons[row.id] ?? ""}
                maxLength={2000}
                onChange={(event) =>
                  setReasons({ ...reasons, [row.id]: event.target.value })
                }
              />
            </label>
          )}
          {row.status === "pending" && (
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy}
                onClick={() => void decide(row.id, { decision: "approve" })}
              >
                {t("aiCatalog.approve")}
              </Button>
              <Button
                disabled={busy || !reasons[row.id]?.trim()}
                variant="outline"
                onClick={() =>
                  void decide(row.id, {
                    decision: "return",
                    reason: reasons[row.id]!.trim(),
                  })
                }
              >
                {t("aiCatalog.reject")}
              </Button>
            </div>
          )}
        </article>
      ))}
      {cursor && (
        <CatalogLoadMore cursor={cursor} automatic={!error} busy={busy} onLoad={() => load(cursor)} />
      )}
    </section>
  );
}

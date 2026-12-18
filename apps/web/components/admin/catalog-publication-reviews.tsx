"use client";
import * as React from "react";
import { aiCatalogFailureText } from "@/lib/ai-catalog-failure";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import {
  listPublicationReviews,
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
  const [status, setStatus] =
    React.useState<PublicationReview["status"]>("pending");
  const [busy, setBusy] = React.useState(true);
  const [query, setQuery] = React.useState("");
  const [notice, setNotice] = React.useState<ReviewDecision["decision"] | null>(null);
  const [error, setError] = React.useState<{ cause: unknown } | null>(null);
  const [reasons, setReasons] = React.useState<Record<string, string>>({});
  const [revision, setRevision] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    setBusy(true);
    setError(null);
    void listPublicationReviews()
      .then(
        (value) => {
          if (active) setRows(value);
        },
        cause => {
          if (active) {
            setRows([]);
            setError({ cause });
          }
        },
      )
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [revision]);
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
  const matches = rows.filter(row => {
    if (row.kind !== kind) return false;
    const text = [row.definition.input.name, row.submittedBy, row.orgId, row.versionId, row.entityId]
      .join(" ").toLowerCase().normalize("NFKC");
    return terms.every(term => text.includes(term));
  });
  const filtered = matches.filter(row => row.status === status);
  return (
    <section className="min-w-0 space-y-4" aria-busy={busy}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-24 font-semibold tracking-tight md:text-30">{t("aiCatalog.reviews")}</h1>
        <Button variant="outline" disabled={busy} onClick={() => setRevision(value => value + 1)}>{t("adminCommon.refresh")}</Button>
      </header>
      <Input aria-label={t("aiCatalog.reviewSearch")} placeholder={t("aiCatalog.reviewSearch")}
        type="search" value={query} onChange={event => setQuery(event.target.value)} />
      <div className="flex flex-wrap gap-2">
        {(["pending", "approved", "rejected"] as const).map((value) => (
          <Button
            key={value}
            aria-pressed={value === status}
            variant={value === status ? "primary" : "outline"}
            size="sm"
            onClick={() => setStatus(value)}
          >
            {t(
              value === "pending"
                ? "aiCatalog.pending"
                : value === "approved"
                  ? "aiCatalog.approved"
                  : "aiCatalog.returned",
            )}
            <span aria-hidden className="tabular-nums">{matches.filter(row => row.status === value).length}</span>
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
          <h3 className="text-16 font-semibold">{row.definition.input.name}</h3>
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
    </section>
  );
}

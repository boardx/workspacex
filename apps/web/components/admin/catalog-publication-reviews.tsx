"use client";
import * as React from "react";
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
    <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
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
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(false);
  const [reasons, setReasons] = React.useState<Record<string, string>>({});
  const [revision, setRevision] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    setBusy(true);
    setError(false);
    void listPublicationReviews()
      .then(
        (value) => {
          if (active) setRows(value);
        },
        () => {
          if (active) setError(true);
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
    setBusy(true);
    setError(false);
    try {
      await decidePublicationReview(id, decision);
      setReasons((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      setRevision((value) => value + 1);
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  const filtered = rows.filter(
    (row) => row.kind === kind && row.status === status,
  );
  return (
    <section className="space-y-3 rounded-lg border p-4" aria-busy={busy}>
      <h2>{t("aiCatalog.reviews")}</h2>
      <div className="flex gap-2">
        {(["pending", "approved", "rejected"] as const).map((value) => (
          <Button
            key={value}
            aria-pressed={value === status}
            variant={value === status ? "primary" : "outline"}
            onClick={() => setStatus(value)}
          >
            {t(
              value === "pending"
                ? "aiCatalog.pending"
                : value === "approved"
                  ? "aiCatalog.approved"
                  : "aiCatalog.returned",
            )}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert">
          {t("aiCatalog.failed")}{" "}
          <Button onClick={() => setRevision((value) => value + 1)}>
            {t("adminCommon.retry")}
          </Button>
        </p>
      )}
      {!error && !busy && !filtered.length && <p>{t("aiCatalog.empty")}</p>}
      {filtered.map((row) => (
        <article key={row.id} className="space-y-2 border-t py-2">
          <h3>{row.definition.input.name}</h3>
          <p>{row.definition.input.description}</p>
          <pre className="whitespace-pre-wrap break-words">
            {row.definition.kind === "agent"
              ? row.definition.input.instructions
              : row.definition.input.content}
          </pre>
          <p>
            {row.orgId} · {row.entityId}
          </p>
          <p>
            {t("aiCatalog.version")} {row.versionId}
          </p>
          <CatalogReviewAudit audit={row} />
          {row.status === "pending" && (
            <label className="block text-sm">
              {t("aiCatalog.reviewReason")}
              <Textarea
                value={reasons[row.id] ?? ""}
                maxLength={2000}
                onChange={(event) =>
                  setReasons({ ...reasons, [row.id]: event.target.value })
                }
              />
            </label>
          )}
          {row.status === "pending" && (
            <div className="flex gap-2">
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

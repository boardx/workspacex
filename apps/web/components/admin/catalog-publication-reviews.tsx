"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import {
  listPublicationReviews,
  decidePublicationReview,
  type PublicationReview,
  type AiCatalogKind,
} from "@/lib/ai-catalog-admin";

export function CatalogPublicationReviews({ kind }: { kind: AiCatalogKind }) {
  const { t } = useI18n();
  const [rows, setRows] = React.useState<PublicationReview[]>([]);
  const [status, setStatus] =
    React.useState<PublicationReview["status"]>("pending");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(false);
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
  async function decide(id: string, decision: "approve" | "return") {
    setBusy(true);
    setError(false);
    try {
      await decidePublicationReview(id, decision);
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
          {row.status === "pending" && (
            <div className="flex gap-2">
              <Button
                disabled={busy}
                onClick={() => void decide(row.id, "approve")}
              >
                {t("aiCatalog.approve")}
              </Button>
              <Button
                disabled={busy}
                variant="outline"
                onClick={() => void decide(row.id, "return")}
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

"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import Link from "next/link";
import { withProjectId } from "@/components/project/project-links";
import { ApiError } from "@/lib/api-client";
import { loadDigitalExperts, type DigitalExpertCatalogRow } from "@/lib/interview-api";
import { ArrowLeft, MessageSquare } from "lucide-react";
import { findMockDigitalExpert } from "@/lib/mock/digital-expert-personas";
import { ExpertAvatarEditor } from "./expert-avatar";

export function DigitalExpertDetail({ expertId, projectId }: { expertId: string; projectId?: string | null }) {
 const { t } = useI18n();
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const focusAfterRetry = React.useRef(false);
  const mock = findMockDigitalExpert(expertId);
  const [attempt, setAttempt] = React.useState(0);
  const [published, setPublished] = React.useState<{ id: string; expert: DigitalExpertCatalogRow | null; failed?: boolean } | null>(null);
  React.useEffect(() => {
    if (mock) return;
    let active = true;
    void loadDigitalExperts().then(
      ({ items }) => { if (active) setPublished({ id: expertId, expert: items.find((item) => item.expertId === expertId) ?? null }); },
      (cause: unknown) => { if (active) setPublished({ id: expertId, expert: null, failed: !(cause instanceof ApiError && [401, 403, 404].includes(cause.status)) }); },
    );
    return () => { active = false; };
  }, [expertId, mock, attempt]);
  const expert = mock ?? (published?.id === expertId ? published.expert : null);

  React.useEffect(() => {
    if (!expert || !focusAfterRetry.current) return;
    focusAfterRetry.current = false;
    if (document.activeElement === document.body) headingRef.current?.focus();
  }, [expert]);

  if (!expert) {
    const failed = published?.id === expertId && published.failed;
    return (
      <main className="min-w-0 flex-1 bg-background text-sm text-muted-foreground">
        <div className="mx-auto w-full max-w-5xl px-6 py-8 lg:px-10 lg:py-10"><Link href={withProjectId("/itv?tab=experts", projectId)} className="inline-flex items-center gap-2"><ArrowLeft className="size-4" aria-hidden />{t("itv.experts.back")}</Link><p className="mt-6" role={failed ? "alert" : "status"}>{failed ? t("itv.experts.error") : published?.id === expertId ? t("itv.experts.unavailable") : t("itv.experts.loading")}</p>
          {failed && <button type="button" className="mt-3 rounded-control border px-4 py-2" onClick={() => { focusAfterRetry.current = true; setPublished(null); setAttempt(value => value + 1); }}>{t("itv.retry")}</button>}
        </div>
      </main>
    );
  }

  return (
    <main data-testid="itv-expert-detail" className="min-w-0 flex-1 overflow-y-auto bg-background">
      <div className="mx-auto w-full max-w-5xl px-6 py-8 lg:px-10 lg:py-10">
        <Link
          href={withProjectId("/itv?tab=experts", projectId)}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-background-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden /> {t("itv.experts.back")}
        </Link>

        <article className="mt-6 rounded-2xl border border-border bg-card p-6 shadow-sm lg:p-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-4">
              <ExpertAvatarEditor expertId={expert.expertId} displayName={expert.displayName} compact />
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold">{expert.displayName}</h1>
                  <span className="rounded-full bg-primary/10 px-2 py-1 text-[10px] font-medium text-primary">{mock ? t("itv.experts.simulated") : t("itv.experts.published")}</span>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{expert.role}</p>
                <p className="mt-1 text-xs text-muted-foreground">{expert.location}</p>
              </div>
            </div>
            <Link
              data-testid="itv-expert-detail-quick"
              href={withProjectId(`/itv/quick/new?expertId=${encodeURIComponent(expert.expertId)}`, projectId)}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground shadow-sm"
            >
              <MessageSquare className="size-4" aria-hidden /> {t("itv.experts.quick")}
            </Link>
          </div>

          <div className="mt-8 grid gap-5 lg:grid-cols-2">
            <section className="rounded-xl border border-border p-5">
              <h2 className="text-sm font-semibold">{t("itv.experts.background")}</h2>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">{expert.bio}</p>
            </section>
            <section className="rounded-xl border border-border p-5">
              <h2 className="text-sm font-semibold">{t("itv.experts.advice")}</h2>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">{expert.typicalAdvice}</p>
            </section>
          </div>

          <div className="mt-5 rounded-xl bg-muted/60 p-4 text-xs leading-6 text-muted-foreground">
            <span className="font-medium text-background-foreground">{t("itv.experts.useBoundary")}</span>{expert.materialBoundary}
          </div>
        </article>
      </div>
    </main>
  );
}

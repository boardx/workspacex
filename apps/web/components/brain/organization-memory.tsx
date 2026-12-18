"use client";

import * as React from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSession } from "@/components/session/session-provider";
import { isScopeOpen, countByKind, ORGANIZATION_BRAIN_HREF, ORGANIZATION_BRAIN_SETUP_HREF } from "@/lib/brain-view";
import { isGuestLocalSession } from "@/lib/guest-chat-store";
import { useI18n } from "@/lib/i18n/provider";
import { fetchOrgKnowledge, knowledgeGraphErrorCode, type OrgKnowledge } from "@/lib/knowledge-graph-api";
import { ClaimTimeBadges } from "@/components/chat/knowledge/claim-time-badges";
import { graphClaimKindLabel, graphTriStateLabel } from "@/lib/knowledge-graph-copy";
import { OrganizationBrainSetup } from "./organization-brain-setup";
import { knowledgePeriod, OrganizationKnowledgeRecord, OrganizationKnowledgeReview, type KnowledgePeriod } from "./organization-knowledge-review";
import type { KgClaimKind } from "@repo/contracts/chat-knowledge-graph";

export function OrganizationMemoryScreen({ claimId, setup }: { claimId?: string; setup?: boolean } = {}) {
  const { t } = useI18n();
  const { identity, session } = useSession();
  const orgId = session?.currentOrgId;
  const currentIdentity = identity?.org.id === orgId ? identity : null;
  const name = currentIdentity?.org.name;
  const canPublish =
    currentIdentity?.orgRole === "lead" ||
    currentIdentity?.orgRole === "admin" ||
    isGuestLocalSession(session?.sessionToken);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-5" data-testid="brain-organization">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h1 className="text-20 font-semibold tracking-tight">{t("brain.organization.title")}</h1>
          <p className="text-12 text-muted-foreground">
            {name ? t("brain.organization.scope", { name }) : t("brain.layer.org.what")}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/brain">{t("brain.organization.back")}</Link>
        </Button>
      </header>
      {session && orgId && isScopeOpen("org") ? (
        <OrganizationMemory key={JSON.stringify([session.userId, orgId])} orgId={orgId} claimId={claimId} setup={setup} canPublish={canPublish} />
      ) : (
        <p className="text-12 text-muted-foreground">{t("brain.layer.org.denied")}</p>
      )}
    </div>
  );
}

type OrganizationResult =
  | { status: "loading" | "failed" | "denied" }
  | { status: "ready"; knowledge: OrgKnowledge };

export function OrganizationMemory({ orgId, claimId, setup, canPublish = false }: {
  orgId: string; claimId?: string; setup?: boolean; canPublish?: boolean;
}) {
  const { locale, t } = useI18n();
  const [state, setState] = React.useState<OrganizationResult>({ status: "loading" });
  const [attempt, setAttempt] = React.useState(0);
  const [query, setQuery] = React.useState("");
  const [kind, setKind] = React.useState<KgClaimKind | null>(null);

  const [period, setPeriod] = React.useState<KnowledgePeriod>("all");
  const [order, setOrder] = React.useState<"newest" | "oldest">("newest");
  const refresh = () => {
    setState({ status: "loading" });
    setAttempt((previous) => previous + 1);
  };

  React.useEffect(() => {
    const controller = new AbortController();
    fetchOrgKnowledge(controller.signal).then(
      (knowledge) => {
        if (controller.signal.aborted) return;
        setState(knowledge.scope.kind === "org" && knowledge.scope.id === orgId
          ? { status: "ready", knowledge }
          : { status: "denied" });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ status: knowledgeGraphErrorCode(error) === "KG_NOT_VISIBLE" ? "denied" : "failed" });
        }
      },
    );
    return () => controller.abort();
  }, [attempt, orgId]);

  if (state.status === "loading") {
    return <p role="status" className="text-12">{t("brain.layer.org.loading")}</p>;
  }
  if (state.status === "denied") {
    return <p role="alert" className="text-12">{t("brain.layer.org.denied")}</p>;
  }
  if (state.status !== "ready") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-12">{t("brain.layer.org.failed")}</p>
        <Button size="xs" variant="outline" onClick={refresh}>{t("ui.retry")}</Button>
      </div>
    );
  }

  const { claims, objects } = state.knowledge;
  if (setup && !claimId) return <OrganizationBrainSetup key={orgId} orgId={orgId} canPublish={canPublish} published={claims.length} />;

  const objectById = new Map(objects.map((object) => [object.id, object]));
  const q = query.trim().toLocaleLowerCase(locale);
  const focused = claimId ? claims.find((claim) => claim.id === claimId) : undefined;
  const filtered = claimId ? (focused ? [focused] : []) : claims.filter((claim) => (kind === null || claim.kind === kind) &&
    (period === "all" || knowledgePeriod(claim) === period) && (
    q === "" || claim.statement.toLocaleLowerCase(locale).includes(q) ||
    claim.aboutObjectIds.some((id) => {
      const object = objectById.get(id);
      return object && [object.name, ...object.aliases].some((term) => term.toLocaleLowerCase(locale).includes(q));
    })
  )).sort((a, b) => {
    const byDate = (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0);
    return (order === "oldest" ? byDate : -byDate) || a.id.localeCompare(b.id);
  });

  if (claims.length === 0 && !claimId) {
    return (
      <div data-testid="brain-org-content" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4">
        <p className="text-12 text-muted-foreground">{t("brain.layer.org.empty")}</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline"><Link href={ORGANIZATION_BRAIN_SETUP_HREF}>{t("brain.setup.title")}</Link></Button>
          <Button size="sm" variant="ghost" onClick={refresh}>{t("brain.refresh")}</Button>
        </div>
      </div>
    );
  }
  return (
    <section className="flex flex-col gap-3" aria-label={t("brain.organization.title")} data-testid="brain-org-content">
      {claimId ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm" variant="outline"><Link href={ORGANIZATION_BRAIN_HREF}>{t("brain.organization.viewAll")}</Link></Button>
          <Button size="sm" variant="ghost" onClick={refresh}>{t("brain.refresh")}</Button>
          {focused ? <p className="text-12 text-muted-foreground">{t("brain.organization.focused")}</p> : null}
        </div>
      ) : (<>
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="outline"><Link href={ORGANIZATION_BRAIN_SETUP_HREF}>{t("brain.setup.title")}</Link></Button>
        <Button size="sm" variant="ghost" onClick={refresh}>{t("brain.refresh")}</Button>
        <Input type="search" className="max-w-sm" value={query}
          aria-label={t("brain.organization.search")} placeholder={t("brain.organization.search")}
          onChange={(event) => setQuery(event.target.value)} />
        {query ? <Button size="sm" variant="ghost" onClick={() => setQuery("")}>{t("brain.organization.clearSearch")}</Button> : null}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("brain.organization.types")}>
        <Button size="sm" variant={kind === null ? "primary" : "outline"} aria-pressed={kind === null}
          onClick={() => setKind(null)}>{t("brain.organization.all")}</Button>
        {countByKind(claims).map(({ kind: entryKind, count }) => (
          <Button key={entryKind} size="sm" variant={kind === entryKind ? "primary" : "outline"}
            aria-pressed={kind === entryKind} onClick={() => setKind(entryKind)}>
            {graphClaimKindLabel(entryKind, locale)} {count}
          </Button>
        ))}
      </div>
      <OrganizationKnowledgeReview period={period} order={order} onPeriod={setPeriod} onOrder={setOrder} />
      <p role="status" className="text-12 text-muted-foreground">
        {t("brain.organization.summary", { shown: filtered.length, total: claims.length })}
      </p>
      </>)}
      {filtered.length === 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-12 text-muted-foreground">{t(claimId ? "brain.organization.missingClaim" : "brain.organization.noMatches")}</p>
          {claimId ? null : <Button size="sm" variant="outline" onClick={() => {
            setQuery("");
            setKind(null);
            setPeriod("all");
          }}>{t("brain.review.clear")}</Button>}
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card px-4">
          {filtered.map((claim) => (
            <li key={claim.id} className="flex flex-col gap-2 py-3" data-testid={`brain-org-claim-${claim.id}`}>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="outline">{graphClaimKindLabel(claim.kind, locale)}</Badge>
                <Badge tone={claim.triState === "conflict" ? "warning" : "neutral"}>{claim.triState === "confirmed" ? t("brain.organization.state.confirmed") : graphTriStateLabel(claim.triState, locale)}</Badge>
                <ClaimTimeBadges claim={claim} />
              </div>
              <p className="break-words text-14 leading-relaxed">{claim.statement}</p>
              <div className="flex flex-wrap gap-1.5">
                {claim.aboutObjectIds.map((id) => {
                  const object = objectById.get(id);
                  return object ? <Badge key={id} tone="outline">{object.name}</Badge> : null;
                })}
              </div>
              <OrganizationKnowledgeRecord claim={claim} focused={Boolean(claimId)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

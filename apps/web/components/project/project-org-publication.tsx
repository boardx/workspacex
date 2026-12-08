"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { useOptionalSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import {
  fetchOrgKnowledge, knowledgeGraphErrorCode, promoteToOrg, type PromotionChoice, type PromotionResults,
} from "@/lib/knowledge-graph-api";
import { organizationClaimHref } from "@/lib/brain-view";
import { ApiError } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import type { KgClaim } from "@repo/contracts/chat-knowledge-graph";

type Choice = PromotionChoice["choice"];
type Result = PromotionResults["results"][number];
type Outcome = Extract<Result, { outcome: "promoted" | "merged_into_existing" | "coexisting" }>["outcome"];
type Comparison = { readonly id: string; readonly statement: string | null };
type Failure = { readonly key: MessageKey } | { readonly cause: unknown };
type PublicationState =
  | { readonly kind: "review" }
  | { readonly kind: "busy" }
  | { readonly kind: "compare"; readonly existing: Comparison }
  | { readonly kind: "failed"; readonly failure: Failure; readonly retry?: Choice; readonly existing?: Comparison }
  | { readonly kind: "saved"; readonly outcome: Outcome; readonly claimId: string };

const SUCCESS_MESSAGES = {
  promoted: "projectBrain.reason.promoted",
  merged_into_existing: "projectBrain.reason.merged",
  coexisting: "projectBrain.reason.coexisting",
} as const satisfies Record<Outcome, MessageKey>;

function rejectedMessage(result: Extract<Result, { outcome: "rejected" }>): MessageKey {
  if (result.code === "KG_EVIDENCE_REVOKED") return "projectBrain.reason.revokedSource";
  if (result.code === "KG_CONTESTED_NEEDS_RESOLUTION") return "projectBrain.reason.promoteConflict";
  return "projectBrain.reason.promoteNotFound";
}

function failureText(failure: Failure, t: ReturnType<typeof useI18n>["t"], locale: ReturnType<typeof useI18n>["locale"]): string {
  if ("key" in failure) return t(failure.key);
  const code = knowledgeGraphErrorCode(failure.cause);
  if (code === "KG_NOT_OWNER") return t("projectBrain.reason.promoteRole");
  if (code === "KG_NOT_VISIBLE") return t("projectBrain.reason.promoteNoAccess");
  if (failure.cause instanceof ApiError) return httpFailureText(failure.cause.status, locale);
  return t("projectBrain.reason.promoteFailed");
}

export function ProjectOrgPublication({ projectId, claim }: { projectId: string; claim: KgClaim }) {
  const session = useOptionalSession();
  const orgId = session?.session?.currentOrgId;
  const name = session?.organizations.find((org) => org.id === orgId)?.name
    ?? (session?.identity?.org.id === orgId ? session?.identity?.org.name : null);
  return <PublishAction key={JSON.stringify([projectId, claim.id, orgId, session?.session?.userId])}
    projectId={projectId} claim={claim} orgId={orgId} orgName={name} />;
}

function PublishAction({ projectId, claim, orgId, orgName }: { projectId: string; claim: KgClaim; orgId?: string; orgName?: string | null }) {
  const { t, locale } = useI18n();
  const [state, setState] = React.useState<PublicationState | null>(null);
  const inFlight = React.useRef(false);
  const claimId = claim.id;
  const testId = `project-brain-promote-org-${claimId}`;
  const send = async (choice?: Choice, existing?: Comparison) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setState({ kind: "busy" });
    try {
      const out = await promoteToOrg(projectId, [claimId], choice ? [{ claimId, choice }] : undefined);
      const result = out.results.find((item) => item.claimId === claimId);
      if (result === undefined) {
        setState({ kind: "failed", failure: { key: "projectBrain.missingResult" }, retry: choice, existing });
      } else if (result.outcome === "rejected") {
        setState({ kind: "failed", failure: { key: rejectedMessage(result) }, retry: choice, existing });
      } else if (result.outcome === "needs_choice") {
        const id = result.existingPersonalClaimId;
        const knowledge = await fetchOrgKnowledge().catch(() => null);
        const statement = knowledge && (orgId === undefined || knowledge.scope.id === orgId)
          ? knowledge.claims.find((entry) => entry.id === id)?.statement ?? null
          : null;
        setState({ kind: "compare", existing: { id, statement } });
      } else {
        setState({ kind: "saved", outcome: result.outcome, claimId: result.personalClaimId });
      }
    } catch (cause) {
      setState({ kind: "failed", failure: { cause }, retry: choice, existing });
    } finally {
      inFlight.current = false;
    }
  };

  const resultId = `project-brain-promote-org-result-${claimId}`;
  if (state === null) return <Button size="xs" variant="outline" data-testid={testId} onClick={() => setState({ kind: "review" })}>
    {t("projectBrain.rememberOrg")}
  </Button>;
  if (state.kind === "busy") return <p role="status" className="text-11 text-muted-foreground">{t("projectBrain.publishPending")}</p>;
  if (state.kind === "saved") return (
    <div role="status" className="flex flex-wrap items-center gap-2 text-11 text-muted-foreground" data-testid={resultId}>
      {t(SUCCESS_MESSAGES[state.outcome])}
      <Button asChild size="xs" variant="ghost"><a href={organizationClaimHref(state.claimId)}>{t("projectBrain.publishOpenOrg")}</a></Button>
    </div>
  );
  const comparison = state.kind === "compare" ? state.existing : state.kind === "failed" ? state.existing : undefined;
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border-subtle p-2 text-11" data-testid={state.kind === "review" ? `project-brain-publish-review-${claimId}` : resultId}>
      <p className="break-words text-12 text-foreground">{claim.statement}</p>
      {state.kind === "review" ? (
        <p className="text-muted-foreground">
          {orgName ? t("projectBrain.publishTargetNamed", { organization: orgName }) : t("projectBrain.publishTarget")}
          {claim.triState === "pending" ? <> {t("projectBrain.publishConfirmsProject")}</> : null}
        </p>
      ) : null}
      {comparison ? (
        <div className="flex flex-col gap-1">
          <p className="text-muted-foreground">{t("projectBrain.reason.choose")}</p>
          {comparison.statement === null ? <p>{t("projectBrain.publishComparisonUnavailable")}</p> : (
            <p className="break-words">{t("projectBrain.publishExisting", { statement: comparison.statement })}</p>
          )}
        </div>
      ) : null}
      {state.kind === "failed" ? <p role="alert" className="text-destructive">{failureText(state.failure, t, locale)}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {state.kind === "review" ? (
          <Button size="xs" variant="primary" data-testid={`project-brain-publish-confirm-${claimId}`} onClick={() => void send()}>
            {t("projectBrain.publishConfirm")}
          </Button>
        ) : comparison ? (
          <>
            <Button size="xs" variant="outline" disabled={comparison.statement === null}
              data-testid={`project-brain-promote-org-merge-${claimId}`} onClick={() => void send("merge", comparison)}>
              {t("projectBrain.merge")}
            </Button>
            <Button size="xs" variant="outline" data-testid={`project-brain-promote-org-coexist-${claimId}`} onClick={() => void send("coexist", comparison)}>
              {t("projectBrain.coexist")}
            </Button>
          </>
        ) : null}
        {state.kind === "failed" ? (
          <Button size="xs" variant="outline" data-testid={`project-brain-publish-retry-${claimId}`} onClick={() => {
            if (state.retry) void send(state.retry, comparison);
            else setState({ kind: "review" });
          }}>{t(state.retry === "merge" ? "projectBrain.publishRetryMerge" : state.retry === "coexist" ? "projectBrain.publishRetrySeparate" : "ui.retry")}</Button>
        ) : null}
        <Button size="xs" variant="ghost" data-testid={`project-brain-publish-cancel-${claimId}`} onClick={() => setState(null)}>
          {t("projectBrain.cancel")}
        </Button>
      </div>
    </section>
  );
}

"use client";

import * as React from "react";
import { ApiError } from "@/lib/api-client";
import { fetchOrgKnowledge } from "@/lib/knowledge-graph-api";
import { canUseOrganizationDecision } from "@/lib/brain-view";

type ReferenceResult =
  | { status: "loading" | "failed" | "unavailable" }
  | { status: "ready"; id: string; statement: string };

type OrganizationReference = { result: ReferenceResult; retry: () => void };

export const OrganizationDecisionReference = React.createContext<OrganizationReference | null>(null);

export function OrganizationDecisionReferenceProvider({
  claimId, orgId, userId, children,
}: { claimId?: string | null; orgId?: string; userId?: string; children: React.ReactNode }) {
  const key = claimId && orgId && userId ? JSON.stringify([userId, orgId, claimId]) : null;
  const [attempt, setAttempt] = React.useState(0);
  const [snapshot, setSnapshot] = React.useState<{ key: string; result: ReferenceResult } | null>(null);
  React.useEffect(() => {
    if (!key || !orgId || !claimId) {
      setSnapshot(null);
      return;
    }
    const controller = new AbortController();
    const complete = (result: ReferenceResult) => {
      if (!controller.signal.aborted) setSnapshot({ key, result });
    };
    void fetchOrgKnowledge(controller.signal).then(
      ({ scope, claims }) => {
        const claim = scope.kind === "org" && scope.id === orgId
          ? claims.find((item) => item.id === claimId && item.scope.kind === "org" && item.scope.id === orgId)
          : undefined;
        complete(claim && canUseOrganizationDecision(claim)
          ? { status: "ready", id: claim.id, statement: claim.statement }
          : { status: "unavailable" });
      },
      (error: unknown) => {
        const denied = error instanceof ApiError && [401, 403, 404].includes(error.status);
        complete({ status: denied ? "unavailable" : "failed" });
      },
    );
    return () => controller.abort();
  }, [attempt, key, claimId, orgId]);

  const retry = () => {
    setSnapshot(null);
    setAttempt((value) => value + 1);
  };
  return (
    <OrganizationDecisionReference.Provider value={key ? {
      result: snapshot?.key === key ? snapshot.result : { status: "loading" }, retry,
    } : null}>
      {children}
    </OrganizationDecisionReference.Provider>
  );
}

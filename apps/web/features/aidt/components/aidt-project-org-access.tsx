"use client";

import * as React from "react";
import { operations } from "@repo/contracts/identity";
import { Button } from "@/components/ui/button";
import { useOptionalSession, type SessionInfo } from "@/components/session/session-provider";
import { apiRequest } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import { organizationLabel } from "@/lib/org-display";

async function findMemberOrganization(session: SessionInfo, projectId: string, signal: AbortSignal) {
  const operation = operations.authorize;
  let lookupFailed = false;
  for (const orgId of session.orgIds) {
    if (orgId === session.currentOrgId) continue;
    if (signal.aborted) return null;
    try {
      // Ask for the member read on this exact project. Management visibility alone
      // does not authorize it. The workspace checks the roster again after switching.
      const decision = operation.out.parse(await apiRequest(operation.path, {
        method: operation.method,
        body: { orgId, projectId, object: { kind: "project", id: projectId }, action: "read.allHands" },
        sessionToken: session.sessionToken, signal,
      }));
      if (decision.allowed) return orgId;
      if (decision.reasonCode === "AUTH_SERVICE_UNAVAILABLE") lookupFailed = true;
    } catch {
      if (signal.aborted) return null;
      lookupFailed = true;
    }
  }
  if (lookupFailed) throw new Error("AIDT_ORGANIZATION_LOOKUP_FAILED");
  return null;
}

type Lookup = { state: "loading" | "denied" | "failed" } | { state: "found"; orgId: string };

export function AidtProjectOrgAccess({ projectId, session }: { projectId: string; session: SessionInfo }) {
  const { t } = useI18n();
  const context = useOptionalSession();
  const [lookup, setLookup] = React.useState<Lookup>({ state: "loading" });
  const [attempt, setAttempt] = React.useState(0);
  const [switching, setSwitching] = React.useState(false);
  const [switchFailed, setSwitchFailed] = React.useState(false);
  const hasOtherOrganizations = session.orgIds?.some(id => id !== session.currentOrgId) ?? false;
  React.useEffect(() => {
    if (!hasOtherOrganizations) return;
    const controller = new AbortController();
    setLookup({ state: "loading" });
    void findMemberOrganization(session, projectId, controller.signal).then(orgId => {
      if (!controller.signal.aborted) setLookup(orgId ? { state: "found", orgId } : { state: "denied" });
    }).catch(() => {
      if (!controller.signal.aborted) setLookup({ state: "failed" });
    });
    return () => controller.abort();
  }, [session, projectId, attempt, hasOtherOrganizations]);

  if (hasOtherOrganizations && lookup.state === "loading") return <p className="p-4" role="status">{t("aidtHost.orgAccess.finding")}</p>;
  if (lookup.state === "failed") return <div role="alert" className="space-y-3 p-4">
    <p>{t("aidtHost.orgAccess.findFailed")}</p>
    <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>{t("aidtHost.home.retry")}</Button>
  </div>;
  if (lookup.state !== "found" || !context) return <p role="alert" data-testid="aidt-access-denied" className="p-4">{t("aidtHost.orgAccess.denied")}</p>;
  const organization = context.organizations.find(item => item.id === lookup.orgId);
  const label = organization?.nameStatus === "ready" ? organizationLabel(organization) : null;
  async function openOrganization(orgId: string) {
    if (!context || switching) return;
    setSwitching(true);
    setSwitchFailed(false);
    try {
      await context.switchOrganization(orgId);
    } catch {
      setSwitchFailed(true);
    } finally {
      setSwitching(false);
    }
  }
  return <div className="space-y-3 p-4">
    <p>{label ? t("aidtHost.orgAccess.belongsNamed", { label }) : t("aidtHost.orgAccess.belongsOther")}</p>
    <Button disabled={switching} onClick={() => void openOrganization(lookup.orgId)}>
      {switching ? t("aidtHost.orgAccess.switching") : label ? t("aidtHost.orgAccess.switchNamed", { label }) : t("aidtHost.orgAccess.switchOther")}
    </Button>
    {switchFailed && <p role="alert">{t("aidtHost.orgAccess.switchFailed")}</p>}
  </div>;
}

"use client";

import * as React from "react";
import { operations } from "@repo/contracts/identity";
import { Button } from "@/components/ui/button";
import { useOptionalSession, type SessionInfo } from "@/components/session/session-provider";
import { apiRequest } from "@/lib/api-client";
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

  if (hasOtherOrganizations && lookup.state === "loading") return <p className="p-4" role="status">正在查找小组所属的组织…</p>;
  if (lookup.state === "failed") return <div role="alert" className="space-y-3 p-4">
    <p>暂时无法确认小组所属的组织。</p>
    <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>重试</Button>
  </div>;
  if (lookup.state !== "found" || !context) return <p role="alert" data-testid="aidt-access-denied" className="p-4">你没有该项目的访问权限，请联系项目负责人邀请你加入。</p>;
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
    <p>{label ? `这个小组属于「${label}」。` : "这个小组属于你加入的另一个组织。"}</p>
    <Button disabled={switching} onClick={() => void openOrganization(lookup.orgId)}>
      {switching ? "正在切换…" : label ? `切换到 ${label} 并打开` : "切换组织并打开"}
    </Button>
    {switchFailed && <p role="alert">组织切换失败，请重试。</p>}
  </div>;
}

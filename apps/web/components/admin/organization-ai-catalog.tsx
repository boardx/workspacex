"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { AdminNav } from "./admin-nav";
import { AiCatalogWorkspace } from "./ai-catalog-workspace";
import { CapabilityCatalogScreen } from "./capability-catalog-screen";
import { AgentDirectoryWorkspace } from "@/components/agent/agent-directory-workspace";
import { SkillCatalogLive } from "@/components/skill/skill-catalog-live";
import { WorkSkillCatalog } from "@/components/skill/work-skill-catalog";
import { useSession } from "@/components/session/session-provider";
import { useAuthenticatedSessionScope } from "@/lib/authenticated-session-scope";
import { agentChatHref } from "@/lib/agent-directory";
import { isGuestModeActive } from "@/lib/guest-skills-agents-store";
import type { AiCatalogKind } from "@/lib/ai-catalog-admin";

export function OrganizationAiCatalog({
  kind,
  initialScreen,
  standalone = false,
}: {
  kind: AiCatalogKind;
  initialScreen?: string;
  standalone?: boolean;
}) {
  return (
    <AppShell management={!standalone}
      previewRole={null}
      left={
        standalone ? undefined : (
          <AdminNav
            active={kind === "agent" ? "org-agent" : "org-skill"}
            scope="org"
          />
        )
      }
    >
      <OrganizationAiCatalogInner
        kind={kind}
        initialScreen={initialScreen}
        standalone={standalone}
      />
    </AppShell>
  );
}

function OrganizationAiCatalogInner({
  kind,
  initialScreen,
  standalone = false,
}: {
  kind: AiCatalogKind;
  initialScreen?: string;
  standalone?: boolean;
}) {
  const { session, identity } = useSession();
  const revision = useAuthenticatedSessionScope();
  const router = useRouter();
  if (!session?.currentOrgId || revision === null) return null;
  if (!standalone && identity?.orgRole !== "admin") return null;
  const scope = standalone
    ? { scope: "member" as const }
    : { scope: "organization" as const, orgId: session.currentOrgId };
  return (
    <AiCatalogWorkspace
      key={`${revision}:${scope.scope}:${kind}`}
      {...scope}
      kind={kind}
      initialScreen={initialScreen}
    >
      {kind === "agent" ? (
        <AgentDirectoryWorkspace
          onStartChat={(id, prefill) => {
            if (isGuestModeActive(session?.sessionToken)) {
              const params = new URLSearchParams({ guest: "1", agentId: id });
              if (prefill) params.set("prefill", prefill);
              router.push(`/chat?${params.toString()}`);
              return;
            }
            router.push(agentChatHref(id, prefill));
          }}
        />
      ) : initialScreen === "catalog" ? (
        <CapabilityCatalogScreen kind="skill" />
      ) : initialScreen === "work-catalog" ? (
        <WorkSkillCatalog />
      ) : (
        <SkillCatalogLive />
      )}
    </AiCatalogWorkspace>
  );
}

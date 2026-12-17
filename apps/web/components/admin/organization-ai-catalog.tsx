"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { AdminNav } from "./admin-nav";
import { PlatformCatalogScope } from "./platform-ai-catalog";
import { CapabilityCatalogScreen } from "./capability-catalog-screen";
import { PublicAiCatalog } from "./public-ai-catalog";
import { AgentDirectoryWorkspace } from "@/components/agent/agent-directory-workspace";
import { SkillCatalogLive } from "@/components/skill/skill-catalog-live";
import { WorkSkillCatalog } from "@/components/skill/work-skill-catalog";
import { useSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import { agentChatHref } from "@/lib/agent-directory";
import { isGuestModeActive } from "@/lib/guest-skills-agents-store";
import type { AiCatalogKind } from "@/lib/ai-catalog-admin";


type View = "organization" | "public" | "manage" | "catalog" | "work-catalog";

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
    <AppShell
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
  const { t } = useI18n();
  const router = useRouter();
  const initial: View =
    initialScreen === "catalog"
      ? "catalog"
      : initialScreen === "work-catalog"
        ? "work-catalog"
        : initialScreen === "public"
          ? "public"
          : initialScreen === "manage"
            ? "manage"
            : "organization";
  const [view, setView] = React.useState<View>(initial);
  React.useEffect(() => setView(initial), [initial]);
  const canManage = !standalone && identity?.orgRole === "admin";
  const active = view === "manage" && !canManage ? "organization" : view;
  const tabs: { id: View; label: string }[] = [
    { id: "organization", label: t(standalone ? "aiCatalog.organization" : "aiCatalog.local") },
    ...(canManage
      ? [{ id: "manage" as const, label: t("aiCatalog.creations") }]
      : []),
    { id: "public", label: t(standalone ? "aiCatalog.public" : "aiCatalog.available") },
  ];
  return (
    <div
      className="mx-auto w-full max-w-screen-2xl space-y-5 p-4 md:p-6"
      key={`${session?.currentOrgId}:${session?.userId}:${kind}`}
    >
      <div
        className="flex flex-wrap gap-4 border-b"
        aria-label={t(
          kind === "agent" ? "aiCatalog.agentTitle" : "aiCatalog.skillTitle",
        )}
      >
        {tabs.map((tab) => (
          <button type="button"
            key={tab.id}
            className="border-b-2 border-transparent px-2 py-3 text-13 transition-colors hover:text-background-foreground aria-pressed:border-primary aria-pressed:font-semibold"
            onClick={() => {
              setView(tab.id);
              const query = new URLSearchParams(window.location.search);
              query.set(
                "screen",
                tab.id === "organization" ? "library" : tab.id,
              );
              router.replace(
                `${standalone ? "" : "/org-admin"}/${kind}?${query}`,
                { scroll: false },
              );
            }}
            aria-pressed={active === tab.id}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {active === "public" ? (
        <PublicAiCatalog kind={kind} />
      ) : active === "manage" && session ? (
        <PlatformCatalogScope
          orgId={session.currentOrgId}
          token={session.sessionToken}
          kind={kind}
        />
      ) : kind === "agent" ? (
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
      ) : active === "catalog" ? (
        <CapabilityCatalogScreen kind="skill" />
      ) : active === "work-catalog" ? (
        <WorkSkillCatalog />
      ) : (
        <SkillCatalogLive />
      )}
    </div>
  );
}

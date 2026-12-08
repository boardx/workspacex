"use client";

import { useEffect, useState } from "react";
import { Plug } from "lucide-react";
import { AdminNav } from "@/components/admin/admin-nav";
import { AppShell } from "@/components/shell/app-shell";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { listMcpServers, type ListMcpServersOut } from "@/lib/live-mcp-admin";
import { getWorkSkillReadiness, type WorkSkillReadiness } from "@/lib/live-work-skill";
import { OrganizationContent, OrganizationPageHeader, OrganizationSection } from "./organization-content";
import { StandingToolGrantsSection } from "./standing-tool-grants";

type ToolStatus = WorkSkillReadiness["items"][number]["reasonCode"];

export function OrganizationToolsScreen({ category, skillId }: { category?: string; skillId?: string }) {
  const { session } = useSession();
  if (!session) return null;
  return <OrganizationTools key={session.currentOrgId} category={category} skillId={skillId} />;
}

function OrganizationTools({ category, skillId }: { category?: string; skillId?: string }) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const [servers, setServers] = useState<ListMcpServersOut | "error" | null>(null);
  const [status, setStatus] = useState<ToolStatus | "error" | null>(null);

  useEffect(() => {
    let current = true;
    setServers(null);
    void listMcpServers().then(
      (rows) => { if (current) setServers(rows); },
      () => { if (current) setServers("error"); },
    );
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => {
    if (!category || !skillId) return;
    let current = true;
    setStatus(null);
    void getWorkSkillReadiness(skillId).then(
      (result) => {
        if (current) setStatus(result.items.find((item) => item.category === category)?.reasonCode ?? "error");
      },
      () => { if (current) setStatus("error"); },
    );
    return () => { current = false; };
  }, [attempt, category, skillId]);

  const statusMessage = {
    OK: t("orgTools.ready"),
    NO_ENABLED_TOOL: t("orgTools.noEnabledTool"),
    CATEGORY_UNREGISTERED: t("orgTools.unregistered"),
    GRANT_DENIED: t("orgTools.denied"),
    GRANT_LOOKUP_FAILED: t("orgTools.unavailable"),
    error: t("orgTools.unavailable"),
  };

  return (
    <AppShell previewRole={null} left={<AdminNav active="org-tools" />}>
      <OrganizationContent testId="organization-tools">
        <OrganizationPageHeader title={t("adminNavigation.item.org-tools")} icon={Plug}
          actions={<Button variant="outline" onClick={() => setAttempt((value) => value + 1)}>{t("orgTools.refresh")}</Button>} />
        {category && (
          <OrganizationSection title={category} testId="organization-tools-capability">
            <p role="status" className="px-5 py-4 text-13">
              {!skillId ? t("orgTools.openFromSkill") : status === null ? t("orgTools.loading") : statusMessage[status]}
            </p>
          </OrganizationSection>
        )}
        <OrganizationSection title={t("orgTools.connections")} testId="organization-tools-connections">
          <div className="px-5 py-4 text-13">
            {servers === null ? <p role="status">{t("orgTools.loading")}</p>
              : servers === "error" ? <p role="alert">{t("orgTools.unavailable")}</p>
              : servers.length === 0 ? <p>{t("orgTools.noConnections")}</p>
              : (
                <ul className="flex flex-col gap-3">
                  {servers.map((server) => (
                    <li key={server.serverId} className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{server.name}</span>
                      <span className="text-muted-foreground">{t("orgTools.toolCount", { count: server.toolCount })}</span>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        </OrganizationSection>
        <OrganizationSection>
          <div className="px-5 py-4"><StandingToolGrantsSection key={attempt} /></div>
        </OrganizationSection>
      </OrganizationContent>
    </AppShell>
  );
}

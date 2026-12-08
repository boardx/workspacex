"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { ORGANIZATION_BRAIN_HREF } from "@/lib/brain-view";
import { useI18n } from "@/lib/i18n/provider";
import { listProjects, type ProjectListItem } from "@/lib/live-projects";

type Projects =
  | { status: "loading" | "failed" | "denied" }
  | { status: "ready"; items: ProjectListItem[] };

export function OrganizationBrainSetup({
  orgId, canPublish, published,
}: {
  orgId: string; canPublish: boolean; published: number;
}) {
  const { t } = useI18n();
  const [projects, setProjects] = React.useState<Projects>({ status: "loading" });
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!canPublish) return;
    let active = true;
    void listProjects(orgId).then(
      (items) => { if (active) setProjects({ status: "ready", items }); },
      (error: unknown) => {
        if (active) setProjects({ status: error instanceof ApiError && [401, 403].includes(error.status) ? "denied" : "failed" });
      },
    );
    return () => { active = false; };
  }, [attempt, canPublish, orgId]);

  return (
    <section aria-labelledby="brain-setup-title" className="space-y-5 rounded-lg border bg-card p-4 sm:p-6">
      <div className="space-y-1">
        <h2 id="brain-setup-title" className="text-16 font-semibold">{t("brain.setup.title")}</h2>
        <p className="text-14 text-muted-foreground">{t("brain.setup.scope")}</p>
      </div>
      {canPublish ? (
        <ol className="list-decimal space-y-4 ps-5 text-14">
          <li>
            <h3 className="font-medium">{t("brain.setup.choose")}</h3>
            <p className="mt-1 text-muted-foreground">{t("brain.setup.material")}</p>
            <div className="mt-3 space-y-2">
              {projects.status === "loading" && <p role="status">{t("brain.setup.loading")}</p>}
              {projects.status === "denied" && <p role="alert">{t("brain.setup.access")}</p>}
              {projects.status === "failed" && (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="alert">{t("brain.setup.failed")}</p>
                  <Button size="sm" variant="outline" onClick={() => {
                    setProjects({ status: "loading" });
                    setAttempt((value) => value + 1);
                  }}>{t("ui.retry")}</Button>
                </div>
              )}
              {projects.status === "ready" && (
                <>
                  {projects.items.filter((item) => item.status === "active" && item.readOnlyReason === null).length === 0 && (
                    <p>{t("brain.setup.noProjects")}</p>
                  )}
                  {projects.items.map((item) => (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
                      <span className="min-w-0 break-words font-medium">{item.name}</span>
                      {item.status === "active" && item.readOnlyReason === null ? (
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="ghost" asChild>
                            <Link href={`/projects/${encodeURIComponent(item.id)}?tab=content`} aria-label={t("brain.setup.materialNamed", { name: item.name })}>
                              {t("brain.setup.openMaterial")}
                            </Link>
                          </Button>
                          <Button size="sm" variant="outline" asChild>
                            <Link href={`/projects/${encodeURIComponent(item.id)}?tab=brain`} aria-label={t("brain.setup.openNamed", { name: item.name })}>
                              {t("brain.setup.openProject")}
                            </Link>
                          </Button>
                        </div>
                      ) : <span className="text-muted-foreground">{t("brain.setup.readOnly")}</span>}
                    </div>
                  ))}
                  <Button size="sm" variant="ghost" asChild><Link href="/projects">{t("brain.setup.manage")}</Link></Button>
                </>
              )}
            </div>
          </li>
          <li>
            <h3 className="font-medium">{t("brain.setup.review")}</h3>
            <p className="mt-1 text-muted-foreground">{t("brain.setup.reviewHelp")}</p>
          </li>
        </ol>
      ) : <p className="text-14 text-muted-foreground">{t("brain.setup.ask")}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-14">
        <p>{published > 0 ? t("brain.setup.published", { count: published }) : t("brain.setup.waiting")}</p>
        <Button size="sm" variant="outline" asChild>
          <Link href={ORGANIZATION_BRAIN_HREF}>{t("brain.organization.viewAll")}</Link>
        </Button>
      </div>
    </section>
  );
}

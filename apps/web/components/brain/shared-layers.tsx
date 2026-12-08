"use client";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { Building2, Users } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { isScopeOpen, ORGANIZATION_BRAIN_HREF } from "@/lib/brain-view";

const LAYERS: readonly { scope: "project" | "org"; label: MessageKey; what: MessageKey; icon: typeof Users }[] = [
  {
    scope: "project" as const,
    label: "brain.layer.project.label",
    icon: Users,
    what: "brain.layer.project.what",
  },
  {
    scope: "org" as const,
    label: "brain.layer.org.label",
    icon: Building2,
    what: "brain.layer.org.what",
  },
];

/**
 * 项目与组织两层的开放状态只看契约 `KG_SCOPES_ENABLED_PHASE_18`（项目中枢 R7 放开项目，B2-S4 #4428 放开组织）。
 * 没开放的如实写「尚未开放」，不摆示例数字、不演示台账；开放的只说怎么用，真实内容各自在项目大脑 / 组织大脑接口里。
 */
export function SharedLayers() {
  const { t } = useI18n();
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="brain-shared">
      {LAYERS.map((l) => {
        const open = isScopeOpen(l.scope);
        return (
          <div key={l.scope} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4" data-testid={`brain-layer-${l.scope}`}>
            <div className="flex items-center gap-2">
              <l.icon aria-hidden className="h-4 w-4 text-muted-foreground" />
              <span className="text-13 font-medium">{t(l.label)}</span>
              <Badge tone="outline" className="ml-auto" data-testid={`brain-layer-${l.scope}-status`}>
                {open ? t("brain.layer.open") : t("brain.layer.closed")}
              </Badge>
            </div>
            <p className="text-12 text-muted-foreground">{t(l.what)}</p>
            {open && l.scope === "project" ? <Link href="/projects" className="text-12 text-primary underline">{t("brain.layer.project.view")}</Link> : null}
            {open && l.scope === "org" ? <Link href={ORGANIZATION_BRAIN_HREF} className="text-12 text-primary underline">{t("brain.layer.org.view")}</Link> : null}
            {!open ? (
              <p className="text-11 text-muted-foreground">
                {t("brain.layer.closedHint")}
              </p>
            ) : l.scope === "project" ? (
              <p className="text-11 text-muted-foreground" data-testid="brain-layer-project-hint">
                {t("brain.layer.project.hint")}
              </p>
            ) : (
              <p className="text-11 text-muted-foreground" data-testid="brain-layer-org-hint">
                {t("brain.layer.org.hint")}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

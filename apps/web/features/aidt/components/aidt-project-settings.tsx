"use client";
import * as React from "react";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ProjectCollaboratorsPanel } from "@/components/project/project-collaborators-panel";
import { useI18n } from "@/lib/i18n/provider";

/** Mounted only after the workspace's project and actor membership checks. */
export function AidtProjectSettings({
  projectId,
  readOnly,
  defaultOpen = false,
}: {
  projectId: string;
  readOnly: boolean;
  defaultOpen?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(defaultOpen);
  React.useEffect(() => {
    if (defaultOpen) setOpen(true);
  }, [defaultOpen]);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button variant="outline" size="sm" className="gap-1.5" data-testid="aidt-project-settings">
        <UserPlus aria-hidden className="h-4 w-4" />
        <span>{t("aidtHost.members.quickManage")}</span>
        <span className="sr-only">{t("aidtHost.settings.title")}</span>
      </Button>
    </DialogTrigger>
    <DialogContent className="max-w-3xl" data-testid="aidt-settings-dialog">
      <DialogHeader className="pr-8">
        <DialogTitle>{t("aidtHost.settings.title")}</DialogTitle>
        <DialogDescription>{t("aidtHost.settings.desc")}</DialogDescription>
      </DialogHeader>
      <section className="min-h-0 overflow-y-auto" aria-label={t("aidtHost.settings.membersAria")} data-testid="aidt-group-members">
        {open && <ProjectCollaboratorsPanel projectId={projectId} readOnly={readOnly} variant="aidt" />}
      </section>
    </DialogContent>
  </Dialog>;
}

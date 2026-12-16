"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { SectionTitle } from "./parts";
import { ProjectInviteEmailForm } from "./project-invite-email-form";
import { ProjectInviteLinkSection } from "./project-invite-link-section";
import { ProjectInvitePendingList } from "./project-invite-pending-list";
import { listInvitations, describeInvitationFailure, type InvitationListItem } from "@/lib/live-project-invitations";

/**
 * 「邀请成员」卡（#4788，通用项目；只有负责人能看到）：三种方式并列成标签——
 *   按名字（组织里已有的人，`children` 传入：协作者面板原有的指派条）/ 按邮箱 / 按链接，
 * 下面跟一张「待处理邀请」列表。列表由本组件统一拉取，邮箱表单 / 链接区写成功后重新拉一次。
 */
export function ProjectInviteCard({ projectId, nameTab }: { projectId: string; nameTab: React.ReactNode }) {
  const { locale, t } = useI18n();
  const [items, setItems] = React.useState<InvitationListItem[] | undefined>(undefined);
  const [loadErrorCause, setLoadErrorCause] = React.useState<unknown>(null);

  const refresh = React.useCallback(async () => {
    try {
      const out = await listInvitations(projectId);
      setItems(out.invitations);
      setLoadErrorCause(null);
    } catch (e) {
      setLoadErrorCause(() => e);
    }
  }, [projectId]);

  React.useEffect(() => { void refresh(); }, [refresh]);

  const loadError = loadErrorCause === null ? null : describeInvitationFailure(loadErrorCause, locale);
  const liveLink = (items ?? []).find((i) => i.kind === "link" && i.status === "pending") ?? null;
  const onChanged = React.useCallback(() => { void refresh(); }, [refresh]);
  const hidden = "data-[state=inactive]:hidden";

  return (
    <div className="flex flex-col gap-5" data-testid="project-invite-card">
      <section>
        <SectionTitle meta={t("projBilingual.inviteCard.meta")}>{t("projBilingual.inviteCard.title")}</SectionTitle>
        <Card className="p-3.5">
          <Tabs defaultValue="name">
            <TabsList className="max-w-full overflow-x-auto" data-testid="project-invite-methods">
              <TabsTrigger value="name" data-testid="project-invite-method-name">{t("projBilingual.inviteCard.byName")}</TabsTrigger>
              <TabsTrigger value="email" data-testid="project-invite-method-email">{t("projBilingual.inviteCard.byEmail")}</TabsTrigger>
              <TabsTrigger value="link" data-testid="project-invite-method-link">{t("projBilingual.inviteCard.byLink")}</TabsTrigger>
            </TabsList>
            <TabsContent value="name" forceMount className={hidden}>{nameTab}</TabsContent>
            <TabsContent value="email" forceMount className={hidden}>
              <ProjectInviteEmailForm projectId={projectId} onChanged={onChanged} />
            </TabsContent>
            <TabsContent value="link" forceMount className={hidden}>
              <ProjectInviteLinkSection projectId={projectId} existing={liveLink} onChanged={onChanged} />
            </TabsContent>
          </Tabs>
        </Card>
      </section>
      <ProjectInvitePendingList projectId={projectId} items={items} loadError={loadError} onChanged={onChanged} onRetry={onChanged} />
    </div>
  );
}

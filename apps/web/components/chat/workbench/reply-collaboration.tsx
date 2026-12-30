"use client";

import { lazy, Suspense, useState } from "react";
import { UsersRound } from "lucide-react";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { stripControlMarkersForDisplay } from "@/lib/chat-control-markers";
import { stripThinkTags } from "@/lib/guest-chat-store";
import { useI18n } from "@/lib/i18n/provider";
import { isLocalOrg } from "@/lib/identity";
import { isLocalAccountToken } from "@/lib/local-account";

// No board editor, project or messaging fetch on the critical path to reading a reply.
const HandoffDialog = lazy(() => import("./reply-handoff-dialog"));

type Reply = { messageId: string; threadId: string; bearer: string; projectId: string | null; text: string };

export function ReplyCollaboration({ messageId, threadId, bearer, projectId, text }: Reply) {
  const auth = useOptionalSession();
  if (auth?.status !== "authenticated" || !auth.identity || !auth.session) return null;
  const { userId, currentOrgId } = auth.session;
  if (
    auth.session.sessionToken !== bearer ||
    auth.identity.org.id !== currentOrgId ||
    isLocalOrg(auth.identity.org) ||
    isLocalAccountToken(bearer)
  )
    return null;

  const body = stripControlMarkersForDisplay(stripThinkTags(text).replace(/<think>[\s\S]*$/i, "")).trim();
  if (!body) return null;
  return (
    <CollaborationTrigger
      key={JSON.stringify([userId, currentOrgId, auth.identity.orgRole, projectId, threadId, messageId])}
      userId={userId}
      orgId={currentOrgId}
      bearer={bearer}
      projectId={projectId}
      text={body}
    />
  );
}

function CollaborationTrigger(props: Pick<Reply, "bearer" | "projectId" | "text"> & { userId: string; orgId: string }) {
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const [opened, setOpened] = useState(false);
  const [visible, setVisible] = useState(false);
  return (
    <Dialog
      onOpenChange={(open) => {
        setVisible(open);
        if (open) setOpened(true);
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="my-1 min-h-10 max-w-full self-start"
          data-testid="reply-collaborate"
        >
          <UsersRound className="size-4 shrink-0" aria-hidden />
          {zh ? "继续协作" : "Collaborate"}
          <span className="hidden text-muted-foreground sm:inline">
            {zh ? "白板 · 项目 · 团队消息" : "Board · Project · Team"}
          </span>
        </Button>
      </DialogTrigger>
      {opened && (
        <Suspense fallback={<span role="status">{zh ? "正在打开…" : "Opening…"}</span>}>
          <HandoffDialog {...props} visible={visible} />
        </Suspense>
      )}
    </Dialog>
  );
}

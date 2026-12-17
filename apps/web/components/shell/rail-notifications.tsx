"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { TaskNotifications } from "@/components/chat/workbench/task-notifications";
import { useOptionalSession } from "@/components/session/session-provider";
import { workbenchThreadPath } from "@/lib/chat-workbench/project-scope";
import { isUnauthenticatedOrGuestToken } from "@/lib/live-platform-access";
import type { Notification } from "@repo/contracts/notifications";

export function RailNotifications(): React.JSX.Element | null {
  const session = useOptionalSession();
  const router = useRouter();
  const bearer = session?.session?.sessionToken ?? null;
  const openThread = React.useCallback(
    (threadId: string) => router.push(workbenchThreadPath(threadId, null)),
    [router],
  );
  const openWorkspaceMessaging = React.useCallback(
    (roomId?: string, kind?: Notification["kind"]) => {
      if (roomId) {
        const huddleFlag = kind === "huddle" ? "&huddle=1" : "";
        router.push(`/workspace/messages?room=${encodeURIComponent(roomId)}${huddleFlag}`);
      } else if (kind === "friend_request") {
        router.push("/workspace/messages?tab=friends");
      } else {
        router.push("/workspace/messages");
      }
    },
    [router],
  );
  if (bearer === null || isUnauthenticatedOrGuestToken(bearer)) return null;
  return (
    <TaskNotifications
      variant="rail"
      sessionToken={bearer}
      onOpenThread={openThread}
      onOpenMessage={(id) => router.push(`/inbox?message=${encodeURIComponent(id)}`)}
      onOpenWorkspaceMessaging={openWorkspaceMessaging}
    />
  );
}

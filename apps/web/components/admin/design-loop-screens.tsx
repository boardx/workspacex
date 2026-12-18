"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { UiState } from "@/lib/ui-state";
import { QueryClientContext } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { useOptionalSession, useSession } from "@/components/session/session-provider";
import { useFeedback } from "@/components/feedback/feedback-provider";
import { DesignLoopDraftsScreen } from "@/components/design-loop/drafts-screen";
import { DesignLoopInboxScreen } from "@/components/design-loop/inbox-screen";
import { DesignWorkbenchHome } from "@/components/design-loop/workbench-screen";

/**
 * UC-17.8 研发闭环 —— 平台后台三个模块的生产落点包装。
 *
 * ⚠ 这里**不挂** `FeedbackProvider`（D5，2026-09-04）：由 `components/shell/app-shell.tsx`
 *   挂一次，三块屏在 `AppShell` 里渲染，直接消费。原型 mock store 的 Provider 已随
 *   UC-17.8 B6.1（2026-09-05）整个删除——三块屏（草稿 B1 / 收件箱 B3.4 / 工作台 B4.5）都是真栈。
 */

export function FeedbackDraftsScreen({ state }: { state: UiState }) {
  const router = useRouter();
  const feedback = useFeedback();
  const client = React.useContext(QueryClientContext);
  const orgId = useOptionalSession()?.session?.currentOrgId;
  const refreshCount = () => {
    if (orgId) void client?.invalidateQueries({ queryKey: queryKeys.adminNavCounts.all(orgId) });
  };
  const [savedDraft, setSavedDraft] = React.useState<string | null>(null);
  return (
    <DesignLoopDraftsScreen
      key={savedDraft}
      state={state}
      onNewDraft={() => feedback.openFeedback({
        target: { kind: "product" },
        targetLabel: null,
        onDraftSaved: (id) => {
          setSavedDraft(id);
          refreshCount();
        },
      })}
      onDraftRemoved={refreshCount}
      onSubmitted={(feedbackId) => router.push(`/platform-admin/inbox?open=${encodeURIComponent(feedbackId)}`)}
    />
  );
}

/** `useSearchParams` 在静态生成的路由段上要有 Suspense 边界（Next 14），否则整段退化成 CSR。 */
export function DesignLoopInboxAdminScreen({ state }: { state: UiState }) {
  return (
    <React.Suspense fallback={null}>
      <InboxInner state={state} />
    </React.Suspense>
  );
}

function InboxInner({ state }: { state: UiState }) {
  const router = useRouter();
  const sp = useSearchParams();
  const feedback = useFeedback();
  const { identity } = useSession();
  return (
    <DesignLoopInboxScreen
      savedFeedbackId={feedback.savedInboxId}
      onNewFeedback={identity?.orgRole === "admin" ? () => feedback.openFeedback({
        target: { kind: "product" }, targetLabel: null, afterSubmit: "inbox",
      }) : undefined}
      state={state}
      openId={sp?.get("open") ?? null}
      onDeepen={(projectId) => router.push(`/platform-admin/design-workbench/${projectId}`)}
      onOpenWorkbench={() => router.push("/platform-admin/design-workbench")}
      onOpenLinked={(targetId) => {
        // B3.7：关联跳转只换 drawer，不换页；`?open=<id>` 走 replaceState（Next 14.1+ 与
        // `useSearchParams` 同步），不用 `router.replace` 多打一次 RSC 往返、也不重置滚动。
        const url = new URL(window.location.href);
        url.searchParams.set("open", targetId);
        window.history.replaceState(window.history.state, "", url);
      }}
    />
  );
}

export function DesignWorkbenchAdminScreen({ state }: { state: UiState }) {
  const router = useRouter();
  return <DesignWorkbenchHome state={state} onOpenProject={(id) => router.push(`/platform-admin/design-workbench/${id}`)} />;
}

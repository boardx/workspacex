import { RecApp } from "@/components/rec/rec-app";
import type { Identity } from "@/lib/identity";
import { resolvePreviewState } from "@/lib/ui-state";
import { resolveRecScreen, resolveCarrier, resolveRecView } from "@/lib/mock/rec";

import { readLocale } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n/messages";

export function generateMetadata() {
  return { title: translate(readLocale(), "navigation.recording") };
}

/**
 * 录音与转写（05-rec · UC-5.1 ~ 5.4）—— 三载体共享一套转写能力的先行原型。
 *
 * ⚠ 服务端组件：只解析 URL、组装身份，把可序列化 props 交给客户端 RecApp。
 *    事件处理器一律下沉到 RecApp 及其子组件（"use client"）。
 *    真实权限在服务端 NestJS Guard + PostgreSQL RLS；这里的视角/载体/状态切换只是预览。
 */
export default function RecPage({
  searchParams,
}: {
  searchParams: { state?: string; as?: string; org?: string; screen?: string; carrier?: string; mode?: string; projectId?: string; create?: string; session?: string };
}) {
  const uiState = resolvePreviewState(searchParams.state);
  const view = resolveRecView(searchParams.as);
  // Map interviewee view onto project member role without leaking mock tenant identities.
  const projectRole = view === "interviewee" ? "member" : view;
  const identity: Identity = {
    displayName: "Local Workspace",
    avatarUrl: null,
    orgRole: "admin",
    org: {
      id: searchParams.org ?? "guest-local-org",
      name: "Local Workspace",
      kind: "personal-local",
      team: null,
      avatarUrl: null,
    },
    projectRole,
    projectName: null,
    groupName: null,
  };
  const screen = resolveRecScreen(searchParams.screen);
  const carrier = resolveCarrier(searchParams.carrier);

  return (
    <RecApp
      identity={identity}
      uiState={uiState}
      screen={screen}
      carrier={carrier}
      view={view}
      qs={{ as: searchParams.as, carrier: searchParams.carrier, org: searchParams.org, mode: searchParams.mode, projectId: searchParams.projectId, create: searchParams.create, session: searchParams.session }}
    />
  );
}

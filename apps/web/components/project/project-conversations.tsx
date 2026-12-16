"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { MessagesSquare, Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { translate, type MessageKey } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { SectionTitle } from "./parts";
import { UpdatedAt } from "./project-resource-meta";
import { ResourceGrid } from "@/components/ui/resource-card";
import { ProjectContentCard } from "./project-content-card";
import { ApiError, getStoredSessionToken } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import { listThreads, createProjectThread, getThread, setThreadVisibility, type ListThreadsOut } from "@/lib/live-chat";
import { CHAT_VISIBILITY_LABEL } from "@/lib/chat-visibility";

/**
 * 项目内的对话（项目中枢 R4）——研究洞察 › 对话 子页。
 *
 * 读：`listThreads(projectId)`（服务端按 `resolveVisibility` 过滤：本人 / 本组 / 全场，
 *     非成员直接 403，这里如实显示）。分组（今天 / 本周 / 更早）由服务端给，不在前端重排。
 * 写：「新建对话」→ `createProjectThread(projectId)`（`projectId` 非空 ⇒ 线程属于本项目，
 *     可见范围取服务端默认），成功后**直接进入**该线程（`/chat/<id>?projectId=`）。
 * 每张卡片链到 `/chat/<id>?projectId=<projectId>`——chat 壳层用 `?projectId` 把线程列表限定到本项目。
 * 分享（R5）：每张卡上的「可见范围」下拉 → `getThread` 取当前 version → `setThreadVisibility`
 *     （op=setVisibility；服务端只放行创建者或引导师，别人得到 403 `NO_WRITE_ROLE`，这里如实显示）
 *     → 重拉列表。可选范围：组员私聊 / 本组共享 / 全场。
 */
const SHARE_SCOPES = ["member-private", "group-shared", "plenary"] as const;
type ShareScope = (typeof SHARE_SCOPES)[number];
/** 一键新建的默认标题——与个人线程的服务端默认名同字，用户进线程后可改。 */
export const DEFAULT_PROJECT_THREAD_TITLE = translate("zh-CN", "projBilingual.conversations.defaultTitle");

export function ProjectConversations({ projectId, canWrite, embedded = false }: { projectId: string; canWrite: boolean; embedded?: boolean }) {
  const { locale, t } = useI18n();
  const router = useRouter();
  const [data, setData] = React.useState<ListThreadsOut | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [errorCause, setErrorCause] = React.useState<unknown>(null);
  const [creating, setCreating] = React.useState(false);
  const [sharing, setSharing] = React.useState<string | null>(null);
  const [shareErrorCause, setShareErrorCause] = React.useState<unknown>(null);

  const load = React.useCallback(async () => {
    if (!getStoredSessionToken()) { setData(null); return; }
    setLoading(true); setErrorCause(null);
    try {
      setData(await listThreads(projectId));
    } catch (e) {
      setErrorCause(() => e);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  React.useEffect(() => { void load(); }, [load]);

  async function share(threadId: string, scope: ShareScope) {
    setSharing(threadId); setShareErrorCause(null);
    try {
      const current = await getThread(threadId, projectId);
      await setThreadVisibility(threadId, projectId, scope, current.thread.version);
      await load();
    } catch (e) {
      setShareErrorCause(() => e);
    } finally {
      setSharing(null);
    }
  }

  const threadHref = (id: string) => `/chat/${encodeURIComponent(id)}?projectId=${encodeURIComponent(projectId)}`;

  async function create() {
    setCreating(true); setErrorCause(null);
    try {
      // 项目线程 create 空标题是 422 TITLE_INVALID（2026-08-11 人类裁决，
      // `thread-badge-single-source.test.ts` 钉住；只有个人线程留空才起默认名）——
      // 「一键新建」在这里起同一个默认名，进入线程后可改名。
      const out = await createProjectThread(projectId, locale === "en" ? t("projBilingual.conversations.defaultTitle") : DEFAULT_PROJECT_THREAD_TITLE);
      router.push(threadHref(out.threadId));
    } catch (e) {
      setErrorCause(() => e);
      setCreating(false);
    }
  }

  const error = errorCause === null ? null : describeFailure(errorCause, locale);
  const shareError = shareErrorCause === null ? null : describeFailure(shareErrorCause, locale);
  const visibilityLabel = (scope: string) =>
    Object.prototype.hasOwnProperty.call(CHAT_VISIBILITY_LABEL, scope)
      ? t(`projBilingual.conversations.vis.${scope}` as MessageKey)
      : scope;
  const groupHeading = (raw: string) => {
    if (locale !== "en") return raw;
    if (raw === translate("zh-CN", "projBilingual.conversations.groupToday")) return t("projBilingual.conversations.groupToday");
    if (raw === translate("zh-CN", "projBilingual.conversations.groupThisWeek")) return t("projBilingual.conversations.groupThisWeek");
    if (raw === translate("zh-CN", "projBilingual.conversations.groupEarlier")) return t("projBilingual.conversations.groupEarlier");
    return raw;
  };
  const cards = data?.groups.flatMap((g) => g.cards.map((c) => ({ group: g.label, ...c }))) ?? [];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 p-4 sm:p-6" data-testid="project-conversations">
      {!embedded && <div className="flex flex-wrap items-center gap-2">
        <SectionTitle meta={t("projBilingual.conversations.meta")} className="mb-0">{t("projBilingual.conversations.title")}</SectionTitle>
        <span className="flex-1" />
        {canWrite && (
          <Button size="sm" variant="primary" disabled={creating} onClick={() => void create()} data-testid="project-conversations-new">
            <Plus aria-hidden className="h-3.5 w-3.5" />{t("projBilingual.conversations.newInProject")}
          </Button>
        )}
      </div>}

      {shareError !== null && (
        <p className="text-12 text-destructive" data-testid="project-conversations-share-error">{shareError}</p>
      )}
      {error !== null ? (
        <Card><p className="p-4 text-12 text-destructive" data-testid="project-conversations-error">{error}</p></Card>
      ) : loading && data === null ? (
        <Card><p className="p-4 text-12 text-muted-foreground" data-testid="project-conversations-loading">{t("projBilingual.conversations.loading")}</p></Card>
      ) : data === null ? (
        <Card><p className="p-4 text-12 text-muted-foreground" data-testid="project-conversations-anonymous">{t("projBilingual.conversations.signIn")}</p></Card>
      ) : cards.length === 0 ? (
        <Card>
          <p className="p-4 text-12 leading-relaxed text-muted-foreground" data-testid="project-conversations-empty">
            {t("projBilingual.conversations.empty")}{canWrite ? (locale === "en" ? ` ${t("projBilingual.conversations.emptyCreateHint")}` : t("projBilingual.conversations.emptyCreateHint")) : ""}
          </p>
        </Card>
      ) : (
        <div className="flex flex-col gap-3" data-testid="project-conversations-list">
          {data.groups.filter((g) => g.cards.length > 0).map((g) => (
            <section key={g.label}>
              <h3 className="mb-1.5 px-1 text-11 font-medium uppercase tracking-wide text-muted-foreground">{groupHeading(g.label)}</h3>
              <ResourceGrid as="ul">
                {g.cards.map((c) => (
                  <li key={c.id}>
                    <ProjectContentCard
                      href={threadHref(c.id)}
                      linkTestId={`project-conversation-${c.id}`}
                      cardTestId={`project-conversation-card-${c.id}`}
                      icon={MessagesSquare}
                      title={c.title}
                      typeLabel={t("projBilingual.conversations.title")}
                      meta={<UpdatedAt iso={c.lastActivityAt} />}
                      footer={
                        <>
                          {canWrite ? (
                            <Select
                              data-testid={`project-conversation-share-${c.id}`}
                              value={c.visibilityScope}
                              disabled={sharing === c.id}
                              onValueChange={(v) => void share(c.id, v as ShareScope)}
                              options={SHARE_SCOPES.map((k) => ({ value: k, label: visibilityLabel(k) }))}
                              className="min-w-[7rem]"
                            />
                          ) : (
                            <Badge tone="outline">{visibilityLabel(c.visibilityScope)}</Badge>
                          )}
                          {c.artifactCount > 0 && <Badge tone="neutral">{t("projBilingual.conversations.artifactsCount", { count: c.artifactCount })}</Badge>}
                        </>
                      }
                    />
                  </li>
                ))}
              </ResourceGrid>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function describeFailure(e: unknown, locale: Locale): string {
  if (e instanceof ApiError) {
    switch (e.reasonCode) {
      case "NO_PROJECT_ROLE": return translate(locale, "projBilingual.conversations.errNoRole");
      case "NO_WRITE_ROLE": return translate(locale, "projBilingual.conversations.errNoWriteRole");
      case "VERSION_CHANGED": return translate(locale, "projBilingual.conversations.errVersionChanged");
      case "PROJECT_ARCHIVED": return translate(locale, "projBilingual.conversations.errArchived");
      case "AUTH_SERVICE_UNAVAILABLE": return translate(locale, "projBilingual.aiSettings.errAuthUnavailable");
    }
    if (e.status === 401) return translate(locale, "projBilingual.collab.errSessionExpired");
    return httpFailureText(e.status, locale);
  }
  return e instanceof Error ? e.message : translate(locale, "projBilingual.aiSettings.errFailed");
}

"use client";
import * as React from "react";
import { project as C } from "@repo/contracts";
import { useI18n } from "@/lib/i18n/provider";
import { translate } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Toggle } from "@/components/ui/toggle";
import { SectionTitle } from "./parts";
import { ApiError } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import {
  getProjectAiSettings, updateProjectAiSettings,
  type ProjectAiSettings, type ProjectAiSourceKind,
} from "@/lib/live-project-ai-settings";

/**
 * 「AI 权限」面板（项目中枢 B2-S5，#4429）——哪些来源允许进入项目大脑，落库在 `project_ai_settings`。
 *
 * 读：`getProjectAiSettings`（所有项目成员）；没有行 ⇒ 服务端回全集 + `updatedAt: null`，界面如实说「尚未设置过（默认全部允许）」。
 * 写（`canEdit`）：五个开关 + 保存，整体替换；服务端判定 `authorizeManageMembers`（引导师，或组织 lead / admin），越权 403 如实显示。
 * 不可编辑的视角只看徽标，不给开关。每次保存成功后以服务端回显为准，不在本地凭空标「已保存」。
 */
const SOURCES: readonly ProjectAiSourceKind[] = C.ProjectAiSourceKind.options;

export function ProjectAiSettingsPanel({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const { locale, t } = useI18n();
  const [settings, setSettings] = React.useState<ProjectAiSettings | undefined>(undefined);
  const [draft, setDraft] = React.useState<ReadonlySet<ProjectAiSourceKind>>(new Set());
  const [errorCause, setErrorCause] = React.useState<unknown>(null);
  const [busy, setBusy] = React.useState(false);
  const [saved, setSaved] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    setErrorCause(null);
    getProjectAiSettings(projectId)
      .then((out) => {
        if (cancelled) return;
        setSettings(out);
        setDraft(new Set(out.allowedSources));
      })
      .catch((e: unknown) => { if (!cancelled) setErrorCause(() => e); });
    return () => { cancelled = true; };
  }, [projectId]);

  const dirty = settings !== undefined && !sameSet(draft, settings.allowedSources);

  async function save() {
    setBusy(true); setErrorCause(null); setSaved(false);
    try {
      const out = await updateProjectAiSettings({
        projectId,
        allowedSources: SOURCES.filter((k) => draft.has(k)),
      });
      setSettings(out);
      setDraft(new Set(out.allowedSources));
      setSaved(true);
    } catch (e) {
      setErrorCause(() => e);
    } finally {
      setBusy(false);
    }
  }

  const error = errorCause === null ? null : describeFailure(errorCause, locale);

  return (
    <section data-testid="project-ai-settings">
      <SectionTitle meta={t("projBilingual.aiSettings.meta")}>{t("projBilingual.aiSettings.title")}</SectionTitle>
      <Card>
        {settings === undefined && error === null && (
          <p className="p-4 text-12 text-muted-foreground">{t("projBilingual.aiSettings.loading")}</p>
        )}
        {settings !== undefined && (
          <ul className="divide-y divide-border">
            {SOURCES.map((kind) => {
              const on = draft.has(kind);
              const sourceLabel = t(`projBilingual.aiSettings.source.${kind}`);
              return (
                <li key={kind} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  {/* 整行可点：label 指向开关按钮（此前只有右侧那个 28px 的小开关能点） */}
                  <label htmlFor={`project-ai-source-toggle-${kind}`} className={canEdit ? "min-w-0 flex-1 cursor-pointer py-0.5 text-12 text-foreground" : "text-12 text-foreground"}>{sourceLabel}</label>
                  {canEdit ? (
                    <Toggle
                      id={`project-ai-source-toggle-${kind}`}
                      data-testid={`project-ai-source-${kind}`}
                      checked={on}
                      disabled={busy}
                      label={sourceLabel}
                      onCheckedChange={(v) => {
                        setSaved(false);
                        setDraft((prev) => { const next = new Set(prev); if (v) next.add(kind); else next.delete(kind); return next; });
                      }}
                    />
                  ) : (
                    <Badge tone={on ? "success" : "outline"} data-testid={`project-ai-source-${kind}`} data-allowed={on ? "true" : "false"}>
                      {on ? t("projBilingual.aiSettings.allowed") : t("projBilingual.aiSettings.disallowed")}
                    </Badge>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {settings !== undefined && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5">
            <span className="text-12 text-muted-foreground" data-testid="project-ai-settings-meta">
              {canEdit && dirty
                ? <span className="text-warning" data-testid="project-ai-settings-dirty">{t("projBilingual.aiSettings.dirty")}</span>
                : settings.updatedAt === null
                  ? t("projBilingual.aiSettings.neverSet")
                  : t("projBilingual.aiSettings.updatedMeta", {
                      actor: settings.updatedBy ?? "—",
                      time: new Date(settings.updatedAt).toLocaleString(locale === "en" ? "en-US" : "zh-CN"),
                    })}
            </span>
            {canEdit ? (
              <span className="flex items-center gap-2">
                {saved && !dirty && <span className="text-12 text-success" data-testid="project-ai-settings-saved">{t("projBilingual.aiSettings.saved")}</span>}
                <Button size="sm" variant="primary" data-testid="project-ai-settings-save" disabled={!dirty || busy} onClick={() => void save()}>
                  {busy ? t("projBilingual.aiSettings.saving") : t("projBilingual.aiSettings.save")}
                </Button>
              </span>
            ) : (
              <span className="text-12 text-muted-foreground">{t("projBilingual.aiSettings.readOnlyHint")}</span>
            )}
          </div>
        )}
        {error !== null && (
          <p className="border-t border-border px-4 py-2.5 text-12 text-destructive" data-testid="project-ai-settings-error">{error}</p>
        )}
      </Card>
    </section>
  );
}

function sameSet(a: ReadonlySet<ProjectAiSourceKind>, b: readonly ProjectAiSourceKind[]): boolean {
  return a.size === b.length && b.every((k) => a.has(k));
}

function describeFailure(e: unknown, locale: Locale): string {
  if (e instanceof ApiError) {
    switch (e.reasonCode) {
      case "NO_PROJECT_ROLE": return translate(locale, "projBilingual.aiSettings.errNoRole");
      case "ADMIN_NOT_SUPERUSER": return translate(locale, "projBilingual.aiSettings.errAdminNotSuper");
      case "PROJECT_ROLE_INSUFFICIENT": return translate(locale, "projBilingual.aiSettings.errRoleInsufficient");
      case "ORG_ROLE_INSUFFICIENT": return translate(locale, "projBilingual.aiSettings.errOrgInsufficient");
      case "AUTH_SERVICE_UNAVAILABLE": return translate(locale, "projBilingual.aiSettings.errAuthUnavailable");
    }
    return httpFailureText(e.status, locale);
  }
  return e instanceof Error ? e.message : translate(locale, "projBilingual.aiSettings.errFailed");
}

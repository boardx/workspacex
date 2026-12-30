"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { translate } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import { useSession } from "@/components/session/session-provider";
import { createProject } from "@/lib/live-projects";

/**
 * 「新建通用项目」表单体（#4743）—— 弹窗（`CreateProjectDialog`）与 `/project/new` 页内联共用同一份，
 * testid 一字不改（project-new-details / -name / -error(+data-reason) / -create / -cancel），e2e 不论表单
 * 住在哪都能用。只填**项目名称** → `createProject({ kind: "general", blueprintVersionId: null })` →
 * `router.push('/projects/<id>?org=<org>')`。提交期间按钮禁用，失败后恢复可点。
 */
/** 项目名上限（仅前端输入约束：契约只要求非空，但过长的名字会撑坏卡片 / 页头 / 顶栏，留 60 字足够）。 */
export const PROJECT_NAME_MAX_LENGTH = 60;

export function CreateProjectForm({
  cancel, className, autoFocus = true, createProjectAction = createProject, createdHref,
  nameLabel, namePlaceholder, intro, renderFields, footerClassName, additionalBusy = false, nameLocked = false, submitLabel, failurePrefix, errorMessage,
}: {
  /** Presentation and creation extension points; the default is always an ordinary project. */
  cancel: React.ReactNode; className?: string; autoFocus?: boolean;
  createProjectAction?: (input: Parameters<typeof createProject>[0]) => Promise<{ id: string } | null>;
  createdHref?: (projectId: string) => string;
  nameLabel?: string; namePlaceholder?: string; intro?: React.ReactNode; footerClassName?: string;
  renderFields?: (nameField: React.ReactNode, busy: boolean, name: string) => React.ReactNode; additionalBusy?: boolean;
  errorMessage?: (error: unknown) => string | undefined;
  nameLocked?: boolean; submitLabel?: string; failurePrefix?: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { session } = useSession();
  if (!session) throw new Error("CreateProjectForm requires an authenticated session");
  const orgId = session.currentOrgId;
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<{ failure: unknown; code: string | null } | null>(null);
  const lock = React.useRef(false);
  const trimmed = name.trim();
  const nearLimit = name.length >= PROJECT_NAME_MAX_LENGTH - 15;
  const canSubmit = trimmed !== "" && !busy && !additionalBusy;
  const handleCreate = React.useCallback(async () => {
    if (trimmed === "" || additionalBusy || lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      const out = await createProjectAction({ orgId, name: trimmed, kind: "general", blueprintVersionId: null });
      // A custom controller may cancel when its owning scope no longer exists.
      if (!out) return;
      router.push(createdHref ? createdHref(out.id) : `/projects/${encodeURIComponent(out.id)}?org=${encodeURIComponent(orgId)}`);
    } catch (e) {
      setError({ failure: e, code: e instanceof ApiError ? e.reasonCode : null });
      setBusy(false); lock.current = false;
    }
  }, [trimmed, additionalBusy, orgId, router, createProjectAction, createdHref]);
  const nameField = <>
    <label className="flex flex-col gap-1.5"><span className="text-12 text-muted-foreground">{nameLabel ?? t("projects.name")}</span>
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={namePlaceholder ?? t("projects.namePlaceholder")} aria-label={nameLabel ?? t("projects.name")} maxLength={PROJECT_NAME_MAX_LENGTH} data-testid="project-new-name" className="h-9 text-12" disabled={busy || nameLocked} autoFocus={autoFocus} />
    </label>
    {nearLimit && <p className="-mt-1 text-right text-11 text-muted-foreground" data-testid="project-new-name-count" aria-live="polite">{name.length} / {PROJECT_NAME_MAX_LENGTH}</p>}
  </>;
  return <form className={className ?? "flex flex-col gap-3"} data-testid="project-new-details" onSubmit={(e) => { e.preventDefault(); void handleCreate(); }}>
    {intro}
    {renderFields ? renderFields(nameField, busy || nameLocked, trimmed) : nameField}
    {error !== null && <p role="alert" data-testid="project-new-error" data-reason={error.code ?? undefined} className="text-12 text-destructive">{failurePrefix}{errorMessage?.(error.failure) ?? t("projects.createFailed", { error: describeCreateProjectError(error.failure, locale) })}</p>}
    <footer className={footerClassName ?? "flex items-center justify-end gap-2"}>{cancel}<Button type="submit" size="sm" variant="primary" disabled={!canSubmit} data-testid="project-new-create">{busy ? t("projects.creating") : submitLabel ?? t("projects.create")}</Button></footer>
  </form>;
}

/** 说人话，不上屏内部码（原因码留在 `data-reason` 上供排障 / e2e 断言）。 */
export function describeCreateProjectError(e: unknown, locale: Locale = "zh-CN"): string {
  if (e instanceof ApiError) {
    if (e.reasonCode === "ORG_ROLE_INSUFFICIENT") return translate(locale, "projects.createDenied");
    if (e.status === 401) return translate(locale, "projects.sessionExpired");
    return httpFailureText(e.status, locale);
  }
  if (e instanceof TypeError) return translate(locale, "projects.networkError");
  return translate(locale, "projects.unexpectedError");
}

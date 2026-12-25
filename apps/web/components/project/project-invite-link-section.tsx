"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  issueInviteLink, revokeInvitation, describeInvitationFailure, formatInviteDeadline, INVITATION_TTL_DAYS,
  type InvitationListItem, type IssueInviteLinkOut,
} from "@/lib/live-project-invitations";

/**
 * 「按链接」：生成 / 复制 / 重置。链接明文只在签发那一次响应里出现，所以页面刷新后只能告诉负责人
 * 「已有一条有效链接」，要新链接就重置。
 */
export function ProjectInviteLinkSection({ projectId, existing, onChanged, aidt = false }: {
  aidt?: boolean;
  projectId: string;
  /** 列表里现存的待接受链接邀请（用来判断是「生成」还是「重置」）。 */
  existing: InvitationListItem | null;
  onChanged: () => void;
}) {
  const { locale, t } = useI18n();
  const [link, setLink] = React.useState<IssueInviteLinkOut | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [errorCause, setErrorCause] = React.useState<unknown>(null);
  const [confirming, setConfirming] = React.useState<"reset" | "revoke" | null>(null);
  const [copyState, setCopyState] = React.useState<"idle" | "copied" | "failed">("idle");

  const hasLink = link !== null || existing !== null;
  const expiresAt = link?.expiresAt ?? existing?.expiresAt ?? null;

  async function issue() {
    setBusy(true); setErrorCause(null); setConfirming(null); setCopyState("idle");
    try {
      const issued = await issueInviteLink(projectId);
      // Routing hint only. The project and organization are resolved from the token on acceptance.
      setLink(aidt ? { ...issued, inviteUrl: issued.inviteUrl + "&entry=aidt" } : issued);
      onChanged();
    } catch (e) {
      setErrorCause(() => e);
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    const id = link?.invitationId ?? existing?.invitationId;
    if (!id) return;
    setBusy(true); setErrorCause(null); setConfirming(null);
    try {
      await revokeInvitation(projectId, id);
      setLink(null);
      onChanged();
    } catch (e) {
      setErrorCause(() => e);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.inviteUrl);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  const error = errorCause === null ? null : describeInvitationFailure(errorCause, locale);

  return (
    <div className="flex flex-col gap-3" data-testid="project-invite-url-section">
      <p className="text-11 leading-relaxed text-muted-foreground" data-testid="project-invite-url-warning">
        {t("projBilingual.inviteLink.warning", { days: INVITATION_TTL_DAYS })}
      </p>

      {!hasLink && (
        <div>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void issue()} data-testid="project-invite-url-generate">
            {busy ? t("projBilingual.inviteLink.generating") : t("projBilingual.inviteLink.generate")}
          </Button>
        </div>
      )}

      {link !== null && (
        <div className="flex flex-col gap-1.5" data-testid="project-invite-url-block">
          <div className="flex flex-wrap items-center gap-2">
            <Input readOnly value={link.inviteUrl} className="min-w-0 flex-1" aria-label={t("projBilingual.inviteLink.linkAria")}
              onFocus={(e) => e.currentTarget.select()} data-testid="project-invite-url-value" />
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void copy()} data-testid="project-invite-url-copy">
              {copyState === "copied" ? t("projBilingual.inviteLink.copied") : copyState === "failed" ? t("projBilingual.inviteLink.copyFailed") : t("projBilingual.inviteLink.copy")}
            </Button>
          </div>
          {link.replacedInvitationId !== null && (
            <p className="text-10 text-muted-foreground" data-testid="project-invite-url-replaced">{t("projBilingual.inviteLink.replaced")}</p>
          )}
        </div>
      )}

      {link === null && existing !== null && (
        <p className="text-11 text-muted-foreground" data-testid="project-invite-url-existing">
          {t("projBilingual.inviteLink.existing")}
        </p>
      )}

      {hasLink && expiresAt !== null && (
        <p className="text-11 text-muted-foreground" data-testid="project-invite-url-expiry">{t("projBilingual.inviteLink.expiry", { time: formatInviteDeadline(expiresAt, locale) })}</p>
      )}

      {hasLink && (
        <div className="flex flex-wrap items-center gap-2">
          {aidt && !confirming && (
            <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setConfirming("revoke")} data-testid="project-invite-url-revoke">
              {t("projBilingual.invitePending.revoke")}
            </Button>
          )}
          {confirming === "revoke" ? (
            <>
              <span className="text-11 text-destructive">{t("projBilingual.invitePending.revokeConfirm")}</span>
              <Button size="xs" variant="destructive" disabled={busy} onClick={() => void revoke()} data-testid="project-invite-url-revoke-yes">
                {t("projBilingual.invitePending.confirmRevoke")}
              </Button>
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => setConfirming(null)}>
                {t("projBilingual.inviteLink.cancel")}
              </Button>
            </>
          ) : !confirming ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming("reset")} data-testid="project-invite-url-reset">
              {t("projBilingual.inviteLink.reset")}
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2" data-testid="project-invite-url-reset-confirm">
              <span className="text-11 text-destructive">{t("projBilingual.inviteLink.resetConfirm")}</span>
              <Button size="xs" variant="destructive" disabled={busy} onClick={() => void issue()} data-testid="project-invite-url-reset-yes">
                {busy ? t("projBilingual.inviteLink.resetting") : t("projBilingual.inviteLink.confirmReset")}
              </Button>
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => setConfirming(null)} data-testid="project-invite-url-reset-no">
                {t("projBilingual.inviteLink.cancel")}
              </Button>
            </div>
          )}
        </div>
      )}

      {error !== null && <p role="alert" className="text-11 text-destructive" data-testid="project-invite-url-error">{error}</p>}
    </div>
  );
}

"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { translate } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import { Copy } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SectionTitle } from "./parts";
import { ApiError } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import {
  issueProjectInviteLink, revokeProjectInviteLinks, buildProjectInviteLink,
  PARTICIPANT_IDENTITY_LABEL, INVITE_LINK_VALIDITY_LABEL,
  type ParticipantIdentityChoice, type InviteLinkValidity, type IssueInviteLinkOut,
} from "@/lib/live-project-invite";

/**
 * 「邀请成员」面板（项目中枢 R2）——引导师在设置 tab 里签发主链接、复制、重置全部。
 *
 * ⚠ 服务端判定：只有本项目引导师能签发 / 撤销（`assertCanManageInviteLinks`），
 *   其他角色点了得到 403 `PROJECT_ROLE_INSUFFICIENT` / `NO_PROJECT_ROLE`，这里如实显示。
 * ⚠ 签发幂等：同（身份 × 有效期）再点一次拿到同一条链接，不会稀释「撤销一条」。
 * ⚠ 链接只以令牌拼成（`buildProjectInviteLink`），不读服务端的原型路径 `url`。
 */
export function ProjectInvitePanel({ projectId }: { projectId: string }) {
  const { locale, t } = useI18n();
  const [recipientEmail, setRecipientEmail] = React.useState("");
  const [identity, setIdentity] = React.useState<ParticipantIdentityChoice>("member");
  const [validity, setValidity] = React.useState<InviteLinkValidity>("7d");
  const [busy, setBusy] = React.useState(false);
  const [errorKind, setErrorKind] = React.useState<{ type: "workshopFailed" } | { type: "cause"; cause: unknown } | null>(null);
  const [issued, setIssued] = React.useState<IssueInviteLinkOut | null>(null);
  const [copyState, setCopyState] = React.useState<"idle" | "copied" | "failed">("idle");
  const [revoked, setRevoked] = React.useState<number | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const link = issued && typeof window !== "undefined" ? buildProjectInviteLink(issued.token, window.location.origin) : null;

  async function issue(sendEmail = false) {
    setBusy(true); setErrorKind(null); setRevoked(null); setCopyState("idle");
    try {
      const out = await issueProjectInviteLink({ projectId, kind: "main", groupId: null, identity, validity, ...(sendEmail ? { recipientEmail: recipientEmail.trim() } : {}) });
      setIssued(out);
      if (out.emailDelivery === "failed") setErrorKind({ type: "workshopFailed" });
    } catch (e) {
      setErrorKind({ type: "cause", cause: e });
    } finally {
      setBusy(false);
    }
  }

  async function revokeAll() {
    setBusy(true); setErrorKind(null);
    try {
      const out = await revokeProjectInviteLinks(projectId, null);
      setRevoked(out.revokedLinkIds.length);
      setIssued(null);
    } catch (e) {
      setErrorKind({ type: "cause", cause: e });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
      inputRef.current?.select();
    }
  }

  const error = errorKind === null
    ? null
    : errorKind.type === "workshopFailed"
      ? t("invitation.workshopFailed")
      : describeFailure(errorKind.cause, locale);

  return (
    <section data-testid="project-invite-panel">
      <SectionTitle meta={t("projBilingual.workshopInvite.meta")}>{t("projBilingual.inviteCard.title")}</SectionTitle>
      <Card>
        <div className="flex flex-col gap-3 p-3.5">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-10 text-muted-foreground">
              <span>{t("projBilingual.workshopInvite.identityLabel")}</span>
              <Select
                data-testid="project-invite-identity"
                value={identity}
                onValueChange={(v) => setIdentity(v as ParticipantIdentityChoice)}
                options={(Object.keys(PARTICIPANT_IDENTITY_LABEL) as ParticipantIdentityChoice[]).map((k) => ({ value: k, label: t(`projBilingual.workshopInvite.identity.${k}`) }))}
              />
            </label>
            <label className="flex flex-col gap-1 text-10 text-muted-foreground">
              <span>{t("projBilingual.workshopInvite.validityLabel")}</span>
              <Select
                data-testid="project-invite-validity"
                value={validity}
                onValueChange={(v) => setValidity(v as InviteLinkValidity)}
                options={(Object.keys(INVITE_LINK_VALIDITY_LABEL) as InviteLinkValidity[]).map((k) => ({ value: k, label: t(`projBilingual.workshopInvite.validity.${k}`) }))}
              />
            </label>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void issue()} data-testid="project-invite-issue">
              {t("projBilingual.inviteLink.generate")}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void revokeAll()} data-testid="project-invite-revoke-all">
              {t("projBilingual.workshopInvite.revokeAll")}
            </Button>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-10 text-muted-foreground">
              <span>{t("invitation.workshopRecipient")}</span>
              <Input type="email" value={recipientEmail} onChange={(e) => setRecipientEmail(e.target.value)} aria-label={t("invitation.workshopRecipient")} data-testid="project-invite-email" />
            </label>
            <Button size="sm" disabled={busy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail.trim())} onClick={() => void issue(true)} data-testid="project-invite-send-email">{t("invitation.workshopSend")}</Button>
          </div>
          {issued?.emailDelivery === "sent" && <p role="status" data-testid="project-invite-email-sent">{t("invitation.workshopSent")}</p>}
          {link && issued && (
            <div className="flex flex-col gap-1.5 rounded-lg border border-primary/40 bg-primary/5 p-3" data-testid="project-invite-link-block">
              <p className="text-11">
                {t("projBilingual.workshopInvite.linkSummary", {
                  identity: t(`projBilingual.workshopInvite.identity.${identity}`),
                  validity: t(`projBilingual.workshopInvite.validity.${validity}`),
                })}
                {issued.inviteCode ? t("projBilingual.workshopInvite.inviteCodeSuffix", { code: issued.inviteCode }) : ""}
              </p>
              <div className="flex items-center gap-1.5">
                <Input
                  ref={inputRef}
                  readOnly
                  value={link}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-8 flex-1 font-mono text-11"
                  aria-label={t("projBilingual.workshopInvite.linkAria")}
                  data-testid="project-invite-link-url"
                />
                <Button type="button" size="xs" variant="primary" onClick={() => void copy()} data-testid="project-invite-link-copy">
                  <Copy aria-hidden className="h-3 w-3" />
                  {copyState === "copied" ? t("projBilingual.inviteLink.copied") : copyState === "failed" ? t("projBilingual.inviteLink.copyFailed") : t("projBilingual.inviteLink.copy")}
                </Button>
              </div>
              <p className="text-10 text-muted-foreground">{t("projBilingual.workshopInvite.loginHint")}</p>
            </div>
          )}

          {revoked !== null && (
            <p className="text-11 text-muted-foreground" data-testid="project-invite-revoked">
              {t("projBilingual.workshopInvite.revokedSummary", { count: revoked })}
            </p>
          )}
          {error && (
            <p className="text-11 text-destructive" data-testid="project-invite-error">{error}</p>
          )}
        </div>
      </Card>
    </section>
  );
}

function describeFailure(e: unknown, locale: Locale): string {
  if (e instanceof ApiError) {
    switch (e.reasonCode) {
      case "NO_PROJECT_ROLE": return translate(locale, "projBilingual.workshopInvite.errNoRole");
      case "PROJECT_ROLE_INSUFFICIENT": return translate(locale, "projBilingual.workshopInvite.errRoleInsufficient");
      case "AUTH_SERVICE_UNAVAILABLE": return translate(locale, "projBilingual.aiSettings.errAuthUnavailable");
    }
    if (e.status === 401) return translate(locale, "projBilingual.collab.errSessionExpired");
    return httpFailureText(e.status, locale);
  }
  return e instanceof Error ? e.message : translate(locale, "projBilingual.aiSettings.errFailed");
}

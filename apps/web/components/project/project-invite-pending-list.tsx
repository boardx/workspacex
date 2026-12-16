"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { translate } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SectionTitle } from "./parts";
import { humanTime } from "@/lib/human-time";
import {
  resendInvitation, revokeInvitation, describeInvitationFailure, sendErrorText,
  MAX_SENDS_PER_INVITATION, RESEND_COOLDOWN_SECONDS, projectInvitationReasonText,
  type InvitationListItem, type InvitationStatus, type ResendInvitationOut,
} from "@/lib/live-project-invitations";

const STATUS_TONE: Record<InvitationStatus, "attention" | "success" | "neutral" | "outline"> = {
  pending: "attention",
  accepted: "success",
  expired: "neutral",
  revoked: "outline",
};

/** 「重发」按钮当前能不能点；不能点时给出原因（人话），不给一个哑掉的按钮。 */
export function resendAvailability(item: InvitationListItem, now: number, locale: Locale = "zh-CN"): { ok: true; remaining: number } | { ok: false; reason: string } {
  if (item.kind !== "email") return { ok: false, reason: translate(locale, "projBilingual.invitePending.reasonNotEmail") };
  if (item.status !== "pending") return { ok: false, reason: translate(locale, "projBilingual.invitePending.reasonNotPending") };
  const remaining = Math.max(0, MAX_SENDS_PER_INVITATION - item.sendAttempts);
  if (remaining === 0) return { ok: false, reason: projectInvitationReasonText("RESEND_LIMIT_REACHED", locale) };
  if (!item.canResend) return { ok: false, reason: translate(locale, "projBilingual.invitePending.reasonCannotResend") };
  if (item.lastSentAt !== null) {
    const wait = Math.ceil((Date.parse(item.lastSentAt) + RESEND_COOLDOWN_SECONDS * 1000 - now) / 1000);
    if (wait > 0) return { ok: false, reason: translate(locale, "projBilingual.invitePending.reasonCooldown", { wait }) };
  }
  return { ok: true, remaining };
}

/**
 * 「待处理邀请」：邀请的完整历史（新的在前）。失败对邀请人可见；重发 / 撤销各自行内确认，
 * 每次写成功后通知上层重新拉列表（本仓一贯纪律：不在本地 patch）。
 */
export function ProjectInvitePendingList({ projectId, items, loadError, onChanged, onRetry }: {
  projectId: string;
  items: InvitationListItem[] | undefined;
  loadError: string | null;
  onChanged: () => void;
  onRetry: () => void;
}) {
  const { locale, t } = useI18n();
  const [now, setNow] = React.useState(() => Date.now());
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [confirmId, setConfirmId] = React.useState<string | null>(null);
  const [rowErrorCauses, setRowErrorCauses] = React.useState<Record<string, unknown>>({});
  const [rowNotes, setRowNotes] = React.useState<Record<string, ResendInvitationOut>>({});

  // 只在有行处于冷却期时走表，其余时候不占定时器。
  const cooling = (items ?? []).some((i) =>
    i.lastSentAt !== null && Date.parse(i.lastSentAt) + RESEND_COOLDOWN_SECONDS * 1000 > now);
  React.useEffect(() => {
    if (!cooling) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [cooling]);

  async function run(id: string, action: () => Promise<void>) {
    setBusyId(id);
    setRowErrorCauses((r) => { const { [id]: _a, ...rest } = r; return rest; });
    setRowNotes((r) => { const { [id]: _a, ...rest } = r; return rest; });
    try {
      await action();
    } catch (e) {
      setRowErrorCauses((r) => ({ ...r, [id]: e }));
    } finally {
      setBusyId(null);
    }
  }

  const resend = (item: InvitationListItem) => run(item.invitationId, async () => {
    const out = await resendInvitation(projectId, item.invitationId);
    setNow(Date.now());
    setRowNotes((r) => ({ ...r, [item.invitationId]: out }));
    onChanged();
  });

  const revoke = (item: InvitationListItem) => run(item.invitationId, async () => {
    await revokeInvitation(projectId, item.invitationId);
    setConfirmId(null);
    onChanged();
  });

  return (
    <section data-testid="project-invite-pending">
      <SectionTitle meta={t("projBilingual.invitePending.meta")}>{t("projBilingual.invitePending.title")}</SectionTitle>
      <Card>
        {loadError !== null ? (
          <div className="flex flex-wrap items-center gap-2 p-4">
            <p className="text-11 text-destructive" data-testid="project-invite-pending-error">{loadError}</p>
            <Button size="xs" variant="outline" onClick={onRetry} data-testid="project-invite-pending-retry">{t("projBilingual.invitePending.retry")}</Button>
          </div>
        ) : items === undefined ? (
          <p className="p-4 text-11 text-muted-foreground" data-testid="project-invite-pending-loading">{t("projBilingual.invitePending.loading")}</p>
        ) : items.length === 0 ? (
          <p className="p-4 text-11 text-muted-foreground" data-testid="project-invite-pending-empty">{t("projBilingual.invitePending.empty")}</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="project-invite-pending-list">
            {items.map((item) => {
              const id = item.invitationId;
              const avail = resendAvailability(item, now, locale);
              const failure = item.status === "pending" ? sendErrorText(item.lastSendError, locale) : null;
              const canRevoke = item.status === "pending";
              const noteOut = rowNotes[id];
              const rowNoteText = noteOut
                ? noteOut.outcome === "sent"
                  ? t("projBilingual.invitePending.noteResent", { remaining: noteOut.remainingSends })
                  : (sendErrorText(noteOut.lastSendError, locale) ?? t("projBilingual.invitePending.noteSendFailed"))
                : undefined;
              const rowErrorText = rowErrorCauses[id] !== undefined ? describeInvitationFailure(rowErrorCauses[id], locale) : undefined;
              return (
                <li key={id} className="flex flex-col gap-1.5 px-3.5 py-3" data-testid={`project-invite-item-${id}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 break-all text-12 font-medium" data-testid={`project-invite-item-target-${id}`}>
                      {item.kind === "email" ? item.email : t("projBilingual.invitePending.linkTarget")}
                    </span>
                    <Badge tone="outline">{item.kind === "email" ? t("projBilingual.invitePending.emailBadge") : t("projBilingual.invitePending.linkBadge")}</Badge>
                    <Badge tone={STATUS_TONE[item.status]} data-testid={`project-invite-item-status-${id}`}>
                      {t(`projBilingual.invitePending.status.${item.status}`)}
                    </Badge>
                  </div>
                  <p className="text-10 text-muted-foreground" data-testid={`project-invite-item-meta-${id}`}>
                    {t("projBilingual.invitePending.invitedBy", { name: item.invitedByName })}
                    {item.kind === "email" && (
                      <> · {item.lastSentAt !== null ? t("projBilingual.invitePending.lastSent", { time: humanTime(item.lastSentAt, now, locale) }) : t("projBilingual.invitePending.notSentYet")} · {t("projBilingual.invitePending.sentCount", { count: item.sendAttempts })}</>
                    )}
                  </p>
                  {failure !== null && (
                    <p className="text-10 text-destructive" data-testid={`project-invite-item-failure-${id}`}>{failure}</p>
                  )}
                  {(item.kind === "email" || canRevoke) && item.status === "pending" && (
                    <div className="flex flex-wrap items-center gap-2">
                      {item.kind === "email" && (
                        <>
                          <Button size="xs" variant="outline" disabled={busyId === id || !avail.ok}
                            onClick={() => void resend(item)} data-testid={`project-invite-item-resend-${id}`}>
                            {busyId === id ? t("projBilingual.invitePending.processing") : t("projBilingual.inviteEmail.resend")}
                          </Button>
                          {avail.ok ? (
                            <span className="text-10 text-muted-foreground" data-testid={`project-invite-item-remaining-${id}`}>{t("projBilingual.invitePending.remaining", { count: avail.remaining })}</span>
                          ) : (
                            <span className="text-10 text-muted-foreground" data-testid={`project-invite-item-resend-reason-${id}`}>{avail.reason}</span>
                          )}
                        </>
                      )}
                      {confirmId === id ? (
                        <span className="flex flex-wrap items-center gap-2" data-testid={`project-invite-item-revoke-confirm-${id}`}>
                          <span className="text-10 text-destructive">{t("projBilingual.invitePending.revokeConfirm")}</span>
                          <Button size="xs" variant="destructive" disabled={busyId === id} onClick={() => void revoke(item)}
                            data-testid={`project-invite-item-revoke-yes-${id}`}>{t("projBilingual.invitePending.confirmRevoke")}</Button>
                          <Button size="xs" variant="ghost" disabled={busyId === id} onClick={() => setConfirmId(null)}
                            data-testid={`project-invite-item-revoke-no-${id}`}>{t("projBilingual.inviteLink.cancel")}</Button>
                        </span>
                      ) : (
                        <Button size="xs" variant="ghost" disabled={busyId === id} onClick={() => setConfirmId(id)}
                          data-testid={`project-invite-item-revoke-${id}`}>{t("projBilingual.invitePending.revoke")}</Button>
                      )}
                    </div>
                  )}
                  {rowNoteText !== undefined && (
                    <p className="text-10 text-muted-foreground" data-testid={`project-invite-item-note-${id}`}>{rowNoteText}</p>
                  )}
                  {rowErrorText !== undefined && (
                    <p role="alert" className="text-10 text-destructive" data-testid={`project-invite-item-error-${id}`}>{rowErrorText}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}

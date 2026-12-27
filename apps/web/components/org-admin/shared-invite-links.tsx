"use client";

import * as React from "react";
import { AlertTriangle, Ban, Copy, Link2, Plus } from "lucide-react";
import { orgAdmin } from "@repo/contracts";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StateShell, type UiState } from "@/components/state/state-shell";
import { ApiError, getStoredSessionToken } from "@/lib/api-client";
import { buildSharedInviteLink } from "@/lib/activation-link";
import {
  createOrgInviteLink, listOrgInviteLinks, revokeOrgInviteLink,
  type ListOrgInviteLinksOut,
} from "@/lib/live-org-admin";
import { useI18n } from "@/lib/i18n/provider";
import { PeopleSearch, matchesPeople, selectStyle, usePeoplePage, useLatestRead, useRevokeConfirmation } from "./people-controls";
import { PopoverSelect } from "./org-admin-screen";

/**
 * 「共享邀请链接」区块（shared-invite-links delta，人类 2026-08-13 三条拍板）——
 * 挂在 `/org-admin` 邀请标签页下方。
 *
 * New links grant ordinary membership. Legacy pending-review links can be replaced.
 * Link secrets live in the parent tenant/user scope only until dismissed or revoked.
 */

type Expiry = z.infer<typeof orgAdmin.OrgInviteLinkExpiry>;

export type SharedLinkReveal = {
  readonly linkId?: string;
  readonly url: string;
  readonly orgRole: string;
  /** created = 建链即签发；approved = 双人复核批准后签发。 */
  readonly kind: "created" | "approved";
};

type Feedback = (t: Translate) => string;
type Translate = ReturnType<typeof useI18n>["t"];
function roleLabelFor(role: string, t: Translate) {
  switch (role) {
    case "admin": return t("role.admin");
    case "lead": return t("role.lead");
    case "consultant": return t("invitation.memberRole");
    case "compliance": return t("role.compliance");
    default: return role;
  }
}
function expiryLabelFor(value: string, t: Translate) {
  switch (value) {
    case "1d": return t("orgSharedInvites.expiry1d");
    case "7d": return t("orgSharedInvites.expiry7d");
    case "30d": return t("orgSharedInvites.expiry30d");
    default: return value;
  }
}
function statusLabelFor(value: string, t: Translate) {
  switch (value) {
    case "pending-review": return t("invitation.needsResend");
    case "active": return t("orgSharedInvites.statusactive");
    case "expired": return t("orgSharedInvites.statusexpired");
    case "revoked": return t("orgSharedInvites.statusrevoked");
    case "exhausted": return t("orgSharedInvites.statusexhausted");
    default: return value;
  }
}

function statusTone(status: string): "primary" | "warning" | "neutral" | "outline" | "danger" {
  switch (status) {
    case "active": return "primary";
    case "pending-review": return "warning";
    case "exhausted": return "danger";
    default: return "outline";
  }
}

function describeLinkFailure(failure: unknown, t: ReturnType<typeof useI18n>["t"]): string {
  if (failure instanceof ApiError) {
    switch (failure.reasonCode) {
      case "INVITE_SELF_REVIEW_FORBIDDEN":
        return t("orgSharedInvites.selfReview");
      case "VERSION_CHANGED":
        return t("orgSharedInvites.versionChanged");
      case "INVITE_NOT_FOUND":
        return t("orgSharedInvites.notFound");
      case "PROJECT_ROLE_INSUFFICIENT":
        return t("orgSharedInvites.adminOnly");
      case "NO_ORG_MEMBERSHIP":
        return t("orgSharedInvites.membership");
    }
    if (failure.status === 401) return t("orgSharedInvites.unauthorized");
    return t(failure.status >= 500 ? "common.http.server" : "orgSharedInvites.failed");
  }
  return t("orgSharedInvites.failed");
}

/** 一次性链接展示块（#953 四态纪律：展示 / 已复制 / 复制失败降级 / 关闭消失）。 */
function SharedLinkRevealBlock({ reveal, onDismiss }: { reveal: SharedLinkReveal; onDismiss: () => void }) {
  const { t } = useI18n();
  const [copyState, setCopyState] = React.useState<"idle" | "copied" | "failed">("idle");
  const inputRef = React.useRef<HTMLInputElement>(null);
  const reset = React.useRef<number | undefined>(undefined);
  const startCopy = useLatestRead();
  React.useEffect(() => () => window.clearTimeout(reset.current), []);
  const roleLabel = roleLabelFor(reveal.orgRole, t);

  async function copy() {
    const isCurrent = startCopy();
    window.clearTimeout(reset.current);
    try {
      await navigator.clipboard.writeText(reveal.url);
      if (!isCurrent()) return;
      setCopyState("copied");
      reset.current = window.setTimeout(() => setCopyState("idle"), 2500);
    } catch {
      if (!isCurrent()) return;
      setCopyState("failed");
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }

  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3"
      data-testid="org-admin-shared-link-block"
      role="region"
      aria-label={t("orgSharedInvites.onceLabel")}
    >
      <p className="text-12 font-medium">
        {reveal.kind === "approved"
          ? t("orgSharedInvites.approvedReveal", { role: roleLabel })
          : t("orgSharedInvites.createdReveal", { role: roleLabel })}
      </p>
      <div className="flex items-center gap-1.5">
        <Input
          ref={inputRef}
          readOnly
          value={reveal.url}
          onFocus={(e) => e.currentTarget.select()}
          className="h-8 flex-1 font-mono text-11"
          aria-label={t("orgSharedInvites.onceLabel")}
          data-testid="org-admin-shared-link-url"
        />
        <Button type="button" size="xs" variant="primary" onClick={() => void copy()} data-testid="org-admin-shared-link-copy">
          <Copy aria-hidden className="h-3 w-3" />
          {copyState === "copied" ? t("orgSharedInvites.copied") : t("orgSharedInvites.copy")}
        </Button>
      </div>
      {copyState === "copied" && (
        <p role="status" className="text-10 text-success" data-testid="org-admin-shared-link-copied">
          {t("orgSharedInvites.copiedNote")}
        </p>
      )}
      {copyState === "failed" && (
        <p role="alert" className="text-10 text-destructive" data-testid="org-admin-shared-link-copy-failed">
          {t("orgSharedInvites.copyFailed")}
        </p>
      )}
      <p className="text-10 text-warning" data-testid="org-admin-shared-link-once-note">
        {t("orgSharedInvites.onceNote")}
      </p>
      <div>
        <Button type="button" size="xs" variant="ghost" onClick={onDismiss} data-testid="org-admin-shared-link-dismiss">
          {t("orgSharedInvites.dismiss")}
        </Button>
      </div>
    </div>
  );
}

// max_uses is a PostgreSQL integer in 20260813100000_shared_org_invite_links.sql.
const MAX_LINK_USES = 2 ** 31 - 1;

function CreateLinkForm({
  orgId, onCreated, onFailed, onDenied,
}: {
  orgId: string;
  onCreated: (out: { linkId: string; linkToken: string; orgRole: string }, notice: Feedback) => void;
  onFailed: (msg: Feedback) => void;
  onDenied: (error: ApiError) => void;
}) {
  const { t, locale } = useI18n();
  const orgRole = "consultant" as const;
  const [expiry, setExpiry] = React.useState<Expiry>("7d"); // 拍板②：默认 7 天
  const [maxUsesRaw, setMaxUsesRaw] = React.useState(""); // 空 = 无上限（拍板②默认）
  const [fieldError, setFieldError] = React.useState(false);
  const usesRef = React.useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const trimmed = maxUsesRaw.trim();
  const maxUses = trimmed ? Number(trimmed) : null;
  const invalid = maxUses !== null && (!/^\d+$/.test(trimmed) || maxUses <= 0 || maxUses > MAX_LINK_USES);
  const limitText = (t: Translate) => maxUses === null
    ? t("orgSharedInvites.unlimitedNotice")
    : t("orgSharedInvites.limitNotice", { count: maxUses });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (invalid) {
      setFieldError(true);
      usesRef.current?.focus();
      return;
    }
    setFieldError(false);
    setSubmitting(true);
    try {
      const sessionToken = getStoredSessionToken();
      const out = await createOrgInviteLink({ orgId, orgRole, expiry, maxUses });
      if (getStoredSessionToken() !== sessionToken) return;
      if (out.status !== "active" || !out.linkToken) {
        onFailed(t => t("orgPeople.linkUnavailable"));
        return;
      }
      const notice: Feedback = (t) => t("orgSharedInvites.createdNotice", {
        expiry: expiryLabelFor(expiry, t),
        limit: limitText(t),
      });
      onCreated({ linkId: out.linkId, linkToken: out.linkToken, orgRole }, notice);
    } catch (err) {
      if (isDenied(err)) onDenied(err);
      else onFailed((t) => describeLinkFailure(err, t));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-border bg-panel p-3"
      onSubmit={handleSubmit}
      noValidate
      data-testid="org-admin-shared-link-form"
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex w-28 flex-col gap-1">
          <Label id="org-admin-shared-link-expiry-label">{t("orgSharedInvites.expiry")}</Label>
          <PopoverSelect
            value={expiry}
            options={orgAdmin.OrgInviteLinkExpiry.options.map((id) => ({ id, label: expiryLabelFor(id, t) }))}
            onSelect={(id) => setExpiry(id as Expiry)}
            disabled={submitting}
            testid="org-admin-shared-link-expiry"
            ariaLabel={t("orgSharedInvites.expiry")}
          />
        </div>
        <div className="flex w-36 flex-col gap-1">
          <Label htmlFor="org-admin-shared-link-max-uses">{t("orgSharedInvites.maxUses")}</Label>
          <Input
            id="org-admin-shared-link-max-uses"
            inputMode="numeric"
            ref={usesRef}
            aria-describedby={fieldError ? "err-shared-link-max-uses" : undefined}
            value={maxUsesRaw}
            onBlur={() => setFieldError(invalid)}
            onChange={(e) => {
              setMaxUsesRaw(e.currentTarget.value.replace(/[０-９]/g, digit => digit.normalize("NFKC")));
              if (fieldError) setFieldError(false);
            }}
            placeholder={t("orgSharedInvites.unlimited")}
            disabled={submitting}
            aria-invalid={fieldError}
            data-testid="org-admin-shared-link-max-uses"
          />
        </div>
      </div>
      {fieldError ? (
        <p role="alert" id="err-shared-link-max-uses" data-testid="err-shared-link-max-uses" className="text-12 text-destructive">{t("orgPeople.linkMax", { max: MAX_LINK_USES.toLocaleString(locale) })}</p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-12 text-muted-foreground">
          {!invalid && <span role="status" className="mr-2 font-medium text-foreground">
            {t("orgPeople.linkSummary", { expiry: expiryLabelFor(expiry, t), limit: limitText(t) })}
          </span>}
          {t("orgSharedInvites.joinNote")}
        </p>
        <Button type="submit" size="sm" variant="primary" disabled={submitting} data-testid="org-admin-shared-link-create">
          <Plus aria-hidden className="h-3.5 w-3.5" />
          {submitting ? t("orgSharedInvites.creating") : t("orgSharedInvites.create")}
        </Button>
      </div>
    </form>
  );
}

function LinkRow({
  orgId, link, onChanged, onSucceeded, onFailed, onReveal, onRevoked, onDenied, active,
}: {
  orgId: string;
  link: ListOrgInviteLinksOut["links"][number];
  onRevoked: (restoreFocus: boolean) => void;
  onDenied: (error: ApiError) => void;
  active: () => boolean;
  onChanged: () => void;
  onSucceeded: (text: Feedback) => void;
  onFailed: (text: Feedback) => void;
  onReveal: (reveal: SharedLinkReveal) => void;
}) {
  const { t, locale } = useI18n();
  const [busy, setBusy] = React.useState(false);
  const { confirming: confirmingRevoke, setConfirming: setConfirmingRevoke, trigger, cancel, onKeyDown } = useRevokeConfirmation();

  const canRevoke = link.status === "active" || link.status === "pending-review";
  const roleLabel = roleLabelFor(link.orgRole, t);
  const expiryLabel = expiryLabelFor(link.expiry, t);

  async function run(action: () => Promise<Feedback>) {
    setBusy(true);
    try {
      const text = await action();
      if (!active()) return;
      onSucceeded(text);
      onChanged();
    } catch (err) {
      if (!active()) return;
      if (isDenied(err)) {
        onDenied(err);
        return;
      }
      if (err instanceof Error && err.message === "replacement-revoke-failed") {
        onFailed(t => t("invitation.linkReplacementPartial"));
      } else if (err instanceof Error && err.message === "replacement-missing") {
        onFailed(t => t("orgPeople.linkUnavailable"));
      } else {
        onFailed(t => describeLinkFailure(err, t));
      }
      if (err instanceof ApiError && (err.reasonCode === "VERSION_CHANGED" || err.reasonCode === "INVITE_NOT_FOUND")) onChanged();
    } finally {
      setBusy(false);
      setConfirmingRevoke(false);
    }
  }

  return (
    <li onKeyDown={onKeyDown} className="flex flex-col gap-2 px-3 py-2" data-testid={`org-admin-shared-link-${link.linkId}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Link2 aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="text-13 font-medium">{roleLabel}</span>
        <Badge tone={statusTone(link.status)} data-testid={`org-admin-shared-link-${link.linkId}-status`}>
          {statusLabelFor(link.status, t)}
        </Badge>
        <span className="text-10 text-muted-foreground">
          {expiryLabel}
          {link.expiresAt !== null ? t("orgSharedInvites.expiresAt", { date: new Date(link.expiresAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }) }) : t("invitation.needsResend")}
        </span>
        <span className="text-10 text-muted-foreground" data-testid={`org-admin-shared-link-${link.linkId}-used`}>
          {t("orgSharedInvites.joinedCount", { count: link.usedCount, limit: link.maxUses !== null ? ` / ${link.maxUses}` : "" })}
        </span>
        {link.status === "active" && link.maxUses !== null && <span className="text-12 text-muted-foreground">
          {t("orgPeople.remainingSeats", { count: Math.max(0, link.maxUses - link.usedCount) })}
        </span>}
        <span className="break-all text-12 text-muted-foreground">{t("orgSharedInvites.createdBy", { name: link.createdBy })}</span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {link.status === "pending-review" && !confirmingRevoke && (
            <Button type="button" size="xs" variant="outline" disabled={busy}
              data-testid={`org-admin-shared-link-${link.linkId}-replace`}
              onClick={() => run(async () => {
                const sessionToken = getStoredSessionToken();
                const out = await createOrgInviteLink({ orgId, orgRole: "consultant", expiry: link.expiry, maxUses: link.maxUses });
                if (!active() || getStoredSessionToken() !== sessionToken) throw new Error("scope-changed");
                if (out.status !== "active" || !out.linkToken) {
                  onChanged();
                  throw new Error("replacement-missing");
                }
                onReveal({ linkId: out.linkId, url: buildSharedInviteLink(out.linkToken, window.location.origin), orgRole: "consultant", kind: "created" });
                try {
                  await revokeOrgInviteLink(orgId, link.linkId);
                } catch (failure) {
                  if (isDenied(failure)) throw failure;
                  onChanged();
                  throw new Error("replacement-revoke-failed");
                }
                return (t) => t("invitation.linkReplaced");
              })}>
              {t("invitation.replaceLink")}
            </Button>
          )}
          {canRevoke && !confirmingRevoke && (
            <Button
              type="button" size="xs" variant="ghost" disabled={busy}
              ref={trigger}
              aria-label={t("orgPeople.revokeLink", { name: link.createdBy, id: link.linkId.slice(-6) })}
              className="text-destructive"
              onClick={() => setConfirmingRevoke(true)}
              data-testid={`org-admin-shared-link-${link.linkId}-revoke`}
            >
              <Ban aria-hidden className="h-3 w-3" />
              {t("orgSharedInvites.revoke")}
            </Button>
          )}
        </div>
      </div>

      {confirmingRevoke && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5"
          data-testid={`org-admin-shared-link-${link.linkId}-revoke-confirm`}
        >
          <div className="flex items-center gap-1.5 text-11 text-destructive">
            <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" />
            <span>
              {t("orgSharedInvites.revokePrompt", { role: roleLabel, count: link.usedCount })}
            </span>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <Button
              type="button" size="xs" variant="destructive" disabled={busy}
              onClick={() =>
                run(async () => {
                  await revokeOrgInviteLink(orgId, link.linkId);
                  const focused = document.activeElement;
                  onRevoked(focused === document.body || Boolean(cancel.current?.closest("li")?.contains(focused)));
                  return (t) => t("orgSharedInvites.revokedNotice", { role: roleLabelFor(link.orgRole, t) });
                })
              }
              data-testid={`org-admin-shared-link-${link.linkId}-revoke-confirm-yes`}
            >
              {busy ? t("orgSharedInvites.revoking") : t("orgSharedInvites.confirmRevoke")}
            </Button>
            <Button
              type="button" size="xs" variant="ghost" disabled={busy}
              ref={cancel}
              onClick={() => setConfirmingRevoke(false)}
              data-testid={`org-admin-shared-link-${link.linkId}-revoke-confirm-no`}
            >
              {t("orgSharedInvites.cancel")}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function isDenied(error: unknown): error is ApiError & { status: 401 | 403 } {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

export function SharedInviteLinksSection({
  orgId, currentUserId, reveal, onReveal,
}: {
  orgId: string;
  currentUserId: string | null;
  /** Scoped to the current organization and signed-in administrator. */
  reveal: SharedLinkReveal | null;
  onReveal: React.Dispatch<React.SetStateAction<SharedLinkReveal | null>>;
}) {
  const { t } = useI18n();
  const [state, setState] = React.useState<UiState>("loading");
  const [failureMessage, setFailureMessage] = React.useState<unknown>(null);
  const [out, setOut] = React.useState<ListOrgInviteLinksOut | null>(null);
  const [banner, setBanner] = React.useState<{ tone: "success" | "error"; text: Feedback } | null>(null);

  const search = React.useRef<HTMLInputElement>(null);
  const formHeading = React.useRef<HTMLHeadingElement>(null);
  const [creator, setCreator] = React.useState("");
  const [status, setStatus] = React.useState("all");
  const [mine, setMine] = React.useState(false);
  const matches = matchesPeople(creator);
  const filtered = out?.links.filter(link => matches(link.createdBy, statusLabelFor(link.status, t)) &&
    (!mine || currentUserId === link.createdByUserId) &&
    (status === "all" || status === link.status));
  const { target, visibleRows, pagination } = usePeoplePage(filtered ?? [], [creator, status, String(mine)]);
  const startRead = useLatestRead();
  // Keep linked writes alive across row filtering, but not after a session
  // transition or a definitive rejection from the service.
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const active = React.useCallback(() => mounted.current, []);
  const deny = React.useCallback((error: ApiError) => {
    mounted.current = false;
    startRead();
    setOut(null);
    setFailureMessage(error);
    setState("denied");
  }, [startRead]);

  const load = React.useCallback(async () => {
    if (!active()) return;
    const isCurrent = startRead();
    setState("loading");
    setFailureMessage(null);
    try {
      const result = await listOrgInviteLinks(orgId);
      if (!isCurrent()) return;
      setOut(result);
      setState(result.links.length === 0 ? "empty" : "default");
    } catch (err) {
      if (!isCurrent()) return;
      setOut(null);
      if (isDenied(err)) {
        deny(err);
        return;
      }
      setFailureMessage(err);
      setState("dep-failed");
    }
  }, [orgId, startRead, active, deny]);

  // A revoked, expired or exhausted link should no longer be offered for copying.
  React.useEffect(() => {
    const target = reveal?.linkId && out?.links.find(link => link.linkId === reveal.linkId);
    if (reveal && (state === "denied" || (target && target.status !== "active"))) onReveal(null);
  }, [state, out, reveal, onReveal]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 8000);
    return () => clearTimeout(t);
  }, [banner]);

  return (
    <section className="flex flex-col gap-3 pt-2" data-testid="org-admin-shared-links" aria-label={t("orgSharedInvites.title")}>
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Link2 aria-hidden className="h-4 w-4 text-muted-foreground" />
        <h2 ref={formHeading} tabIndex={-1} className="text-13 font-semibold">{t("orgSharedInvites.title")}</h2>
        {out && <>
          <span className="text-12 text-muted-foreground">{t("orgPeople.activeLinks", { count: out.links.filter(link => link.status === "active").length })}</span>
          <Button size="sm" variant="ghost" type="button" className="ml-auto" disabled={state === "loading"} onClick={() => void load()}>{t("orgPeople.refreshLinks")}</Button>
        </>}
      </div>
      <p className="text-11 text-muted-foreground">
        {t("orgSharedInvites.description")}
      </p>

      {state !== "denied" && <CreateLinkForm
        orgId={orgId}
        onDenied={deny}
        onCreated={(created, notice) => {
          if (!active()) return;
          setBanner({ tone: "success", text: notice });
          onReveal({
            linkId: created.linkId,
            url: buildSharedInviteLink(created.linkToken, window.location.origin),
            orgRole: created.orgRole,
            kind: "created",
          });
          void load();
        }}
        onFailed={(text) => setBanner({ tone: "error", text })}
      />}

      {state !== "denied" && reveal && <SharedLinkRevealBlock key={reveal.linkId} reveal={reveal} onDismiss={() => onReveal(null)} />}

      {state !== "denied" && banner ? (
        <div
          role={banner.tone === "error" ? "alert" : "status"}
          data-testid="org-admin-shared-link-banner"
          className={
            banner.tone === "success"
              ? "rounded-md border border-success/30 bg-success/10 px-3 py-2 text-11 text-success"
              : "rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-11 text-destructive"
          }
        >
          {banner.text(t)}
        </div>
      ) : null}

      <StateShell
        state={state}
        emptyHint={t("orgSharedInvites.empty")}
        depFailure={{ what: failureMessage ? describeLinkFailure(failureMessage, t) : t("orgSharedInvites.unavailable"), retry: load }}
        denial={{ layer: "organization", reason: t(failureMessage instanceof ApiError && failureMessage.status === 401 ? "common.http.auth" : "orgSharedInvites.denied") }}
      >
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <PeopleSearch input={search} label={t("orgPeople.linkCreator")} hint={t("orgPeople.linkSearch")} value={creator} onChange={setCreator} />
          <select className={selectStyle} value={status} onChange={e => setStatus(e.target.value)} aria-label={t("orgPeople.linkFilter")}>
            <option value="all">{t("orgPeople.allStatuses")}</option>
            {orgAdmin.OrgInviteLinkStatus.options.map(option => <option key={option} value={option}>{statusLabelFor(option, t)}</option>)}
          </select>
          {currentUserId && <label className="flex items-center gap-2 text-13">
            <input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)} />{t("orgPeople.mine")}
          </label>}
          {(creator || mine || status !== "all") && <Button variant="ghost" size="sm" type="button" onClick={() => { setCreator(""); setMine(false); setStatus("all"); }}>
            {t("orgPeople.reset")}
          </Button>}
        </div>
        <ul ref={target} tabIndex={-1} aria-label={t("orgSharedInvites.title")} className="flex flex-col divide-y divide-border rounded-lg border border-border focus-visible:ring-2 focus-visible:ring-ring" data-testid="org-admin-shared-link-list">
          {filtered?.length === 0 && <li role="status" className="p-5 text-center text-13 text-muted-foreground">{t("orgPeople.noMatches")}</li>}
          {visibleRows.map((link) => (
            <LinkRow
              key={link.linkId}
              orgId={orgId}
              link={link}
              onDenied={deny}
              active={active}
              onRevoked={restoreFocus => {
                if (!active()) return;
                onReveal(current => current?.linkId === link.linkId ? null : current);
                if (restoreFocus) formHeading.current?.focus();
              }}
              onReveal={onReveal}
              onChanged={() => void load()}
              onSucceeded={(text) => setBanner({ tone: "success", text })}
              onFailed={(text) => setBanner({ tone: "error", text })}
            />
          ))}
        </ul>
        {pagination}
      </StateShell>
    </section>
  );
}

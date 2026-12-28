"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/components/session/session-provider";
import { AuthShell } from "@/components/entry/auth-shell";
import { ApiError, apiRequest, getStoredSessionToken } from "@/lib/api-client";
import { buildSharedInviteLink } from "@/lib/activation-link";
import { acceptSharedInvitation, sharedInvitationRejection } from "@/lib/shared-invitation";
import { INVITATION_WORKSPACE, withPreviousOrganizations } from "./use-invitation-session";
import type { MessageKey } from "@/lib/i18n/messages";
import type { LoginOut } from "@/lib/auth";
import { useI18n } from "@/lib/i18n/provider";
import { recordLoginAccountHint } from "@/lib/login-identity-hint";
import { SessionReplacementSupersededError } from "@/lib/session-storage-lock";
import { sanitizeReturnTo } from "@/lib/return-to";

const storageKey = "workspacex.wechat.login";

type WechatLoginProps = {
  appId: string;
  next?: string;
  inviteToken?: string;
  disabled?: boolean;
};

export function WechatLogin({ appId, next, inviteToken, disabled }: WechatLoginProps) {
  const { t } = useI18n();
  const [error, setError] = useState(false);

  function scan() {
    try {
      // Only the nonce travels to WeChat. Keep the invitation in this tab.
      const state = crypto.randomUUID();
      sessionStorage.setItem(storageKey, JSON.stringify({ state, next, inviteToken, expiresAt: Date.now() + 600_000 }));
      const url = new URL("https://open.weixin.qq.com/connect/qrconnect");
      url.search = new URLSearchParams({
        appid: appId, redirect_uri: location.origin + "/login", response_type: "code",
        scope: "snsapi_login", state,
      }).toString();
      url.hash = "wechat_redirect";
      location.assign(url.href);
    } catch {
      setError(true);
    }
  }

  return <div>
    <WechatLoginButton
      onClick={scan}
      disabled={disabled}
      testId={inviteToken ? "link-activate-wechat" : undefined}
      label={t(inviteToken ? "invitation.wechatJoin" : "account.wechatLogin")}
    />
    {error && <p role="alert" className="text-12 text-destructive">{t("account.wechatFailed")}</p>}
  </div>;
}

export function WechatLoginButton({ onClick, disabled, testId, label }: {
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
  label: string;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      className="h-11 w-full gap-2 rounded-lg border-success/30 bg-success/5 text-foreground transition-colors hover:border-success/50 hover:bg-success/10"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="#07a956">
        <path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.122V8.89c-.135-.01-.27-.027-.407-.032zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z" />
      </svg>
      {label}
    </Button>
  );
}

export async function exchangeWechatCode(code: string, expectedAccountOrigin?: string) {
  const login = await apiRequest<LoginOut>("/auth/wechat/login", {
    method: "POST", body: { code }, sessionToken: null, expectedAccountOrigin,
  });
  if (!login.sessionToken || !login.userId) throw new Error("Incomplete login");
  return login;
}

// Own navigation during the exchange. LoginSessionGate would otherwise race
// the saved return path with its default redirect as soon as the session starts.
export function WechatCallback({ state, code }: { state: string; code?: string }) {
  const { t } = useI18n();
  const { status, startSession } = useSession();
  const started = useRef(false);
  const [joining, setJoining] = useState(false);
  const [failure, setFailure] = useState<{ message: MessageKey; invitation?: string } | null>(null);

  useEffect(() => {
    if (status === "loading" || started.current) return;
    started.current = true;
    history.replaceState(null, "", location.pathname);
    async function signIn() {
      let invitation: string | undefined;
      let phase: "login" | "accept" | "enter" = "login";
      try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
        if (!saved || saved.state !== state) throw new Error("Invalid authorization");
        sessionStorage.removeItem(storageKey);
        // Only the invitation button records an explicit join. A login next URL never authorizes one.
        const token = typeof saved.inviteToken === "string" ? saved.inviteToken : undefined;
        if (token) invitation = buildSharedInviteLink(token, "");
        if (!code || !Number.isFinite(saved.expiresAt) || Date.now() >= saved.expiresAt) {
          throw new Error("Authorization no longer valid");
        }
        if (getStoredSessionToken()) throw new SessionReplacementSupersededError();
        const login = await exchangeWechatCode(code);
        if (getStoredSessionToken()) throw new SessionReplacementSupersededError();
        let session = login;
        if (token) {
          setJoining(true);
          phase = "accept";
          // Never publish the personal workspace as an intermediate login.
          const accepted = await acceptSharedInvitation(token, login.sessionToken);
          phase = "enter";
          if (accepted.userId !== login.userId || accepted.session.userId !== login.userId ||
              !accepted.orgId || accepted.session.orgs[0] !== accepted.orgId || !accepted.session.sessionToken) {
            throw new Error("Inconsistent invitation session");
          }
          session = withPreviousOrganizations(accepted.session, login.orgs);
          if (getStoredSessionToken()) throw new SessionReplacementSupersededError();
        }
        await startSession(session, { expectedToken: null });
        if (getStoredSessionToken() !== session.sessionToken) throw new SessionReplacementSupersededError();
        recordLoginAccountHint({ userId: session.userId, method: "wechat", email: null });
        location.replace(token ? INVITATION_WORKSPACE : sanitizeReturnTo(saved.next));
      } catch (error) {
        if (phase === "enter" || (phase === "accept" && error instanceof ApiError && error.reasonCode === "AUTH_SERVICE_UNAVAILABLE")) {
          // Membership already committed. Do not resubmit the invitation to recover the session.
          setFailure({ message: error instanceof SessionReplacementSupersededError
            ? "invitation.sessionPreserved" : "invitation.sessionFailed" });
        } else if (phase === "accept") {
          setFailure({ message: sharedInvitationRejection(error) ?? "invitation.wechatJoinFailed", invitation });
        } else {
          setFailure({ message: invitation && error instanceof SessionReplacementSupersededError
            ? "invitation.accountChanged" : "account.wechatFailed", invitation });
        }
      }
    }
    void signIn();
  }, [code, startSession, state, status]);

  return (
    <AuthShell title={t(joining ? "invitation.wechatJoin" : "account.wechatLogin")}>
      {failure ? (
        <div className="flex flex-col gap-3">
          <p role="alert" className="text-13 text-destructive">{t(failure.message)}</p>
          <a className="text-13 text-primary underline" href={failure.invitation ?? "/login"}>
            {t(failure.invitation ? "invitation.returnToInvite" : "account.goToLogin")}
          </a>
        </div>
      ) : <p role="status">{t(joining ? "invitation.joining" : "ui.checkingYourSession")}</p>}
    </AuthShell>
  );
}

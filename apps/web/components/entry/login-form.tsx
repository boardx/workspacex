"use client";
import { LoginDocumentNavigation } from "./login-session-gate";
import { exchangeWechatCode, WechatLoginButton } from "./wechat-login";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import * as React from "react";
import { Eye, EyeOff, ArrowLeft, Download, Globe } from "lucide-react";
import { StateShell } from "@/components/state/state-shell";
import type { UiState } from "@/lib/ui-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { AUTH_PROVIDERS_LATER, AUTH_POLICY, LOGIN_BRAND } from "@/lib/mock/entry";
import {
  isAccountLocked,
  isEmailNotVerified,
  isLoginRejected,
  login,
  requestPasswordReset,
} from "@/lib/auth";
import { recordLoginAccountHint } from "@/lib/login-identity-hint";
import { apiRequest, getStoredSessionToken } from "@/lib/api-client";
import { auth as AuthContract } from "@repo/contracts";
import { takeAidtVerification } from "@/lib/aidt-invitation-return";
import { useSession } from "@/components/session/session-provider";
import { sanitizeReturnTo } from "@/lib/return-to";
import { useDesktopAccountService } from "@/lib/desktop-account-service";
import { useEdition, useGuestPreview } from "@/lib/edition";
import { WORKSPACEX_UPDATE_MANIFEST_URL } from "@/lib/desktop-update";

const FALLBACK_MACOS_DOWNLOAD_URL = "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.31-arm64.dmg";
const FALLBACK_WINDOWS_DOWNLOAD_URL = "https://files.workspacex.cn/workspacex/WorkspaceX-Setup-0.3.31-x64.exe";

/**
 * Login form (UC-1.1 R3/R8) -- all seven UI states route through StateShell.
 *
 * - D-02: Three third-party buttons remain visible but disabled ("coming soon").
 * - Anti-enumeration: `INVALID_CREDENTIAL` shows one generic message.
 *   `EMAIL_NOT_VERIFIED` / `ACCOUNT_LOCKED` expand to specific copy; unrecognized
 *   failures fall back to the unavailable message.
 * - Forgot password opens the inline reset request flow.
 * - Create organization routes to `/auth/register`.
 * - #547: Invited users receive a static instruction (activation link from admin)
 *   rather than a self-serve join button.
 */


export function LoginForm({ state, next, children }: { state: UiState; next?: string; children?: React.ReactNode }) {
  const { t, locale } = useI18n();
  const edition = useEdition();
  const guestPreview = useGuestPreview();
  const session = useSession();
  const formNavigating = React.useContext(LoginDocumentNavigation);
  const account = useDesktopAccountService();
  const loginBlocked = account.pending || account.failed || account.needsSelection ||
    (account.hasGateway && session.status !== "anonymous");
  // SSR controls must not accept edits before React can preserve their values.
  const [hydrated, setHydrated] = React.useState(false);
  const emailField = React.useRef<HTMLInputElement>(null);
  const passwordField = React.useRef<HTMLInputElement>(null);
  const [sessionFailure, setSessionFailure] = React.useState<"no-org" | "identity" | null>(null);
  const [strictOfflineCore, setStrictOfflineCore] = React.useState(false);
  const [desktopDownloadUrl, setDesktopDownloadUrl] = React.useState<string>(FALLBACK_MACOS_DOWNLOAD_URL);
  React.useEffect(() => {
    setHydrated(true);
    if (edition === "local") {
      if (
        typeof window !== "undefined"
        && ("__TAURI__" in window || "__TAURI_INTERNALS__" in window)
        && typeof fetch === "function"
      ) {
        let activeLocal = true;
        void Promise.resolve(fetch("/_core/mode", { cache: "no-store", credentials: "omit" }))
          .then((res) => (res && res.ok ? res.json() : null))
          .then((mode: { ok?: boolean; strict_offline?: boolean } | null) => {
            if (activeLocal && mode?.ok === true && mode.strict_offline === true) {
              setStrictOfflineCore(true);
            }
          })
          .catch(() => undefined);
        return () => {
          activeLocal = false;
        };
      }
      return;
    }
    const isWindows = typeof navigator !== "undefined" && /windows/i.test(navigator.userAgent);
    setDesktopDownloadUrl(isWindows ? FALLBACK_WINDOWS_DOWNLOAD_URL : FALLBACK_MACOS_DOWNLOAD_URL);
    let active = true;
    void fetch(WORKSPACEX_UPDATE_MANIFEST_URL, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((manifest: { platforms?: { macos?: { url?: string }; windows?: { url?: string } } } | null) => {
        if (!active || !manifest?.platforms) return;
        const resolved = isWindows ? manifest.platforms.windows?.url : manifest.platforms.macos?.url;
        if (typeof resolved === "string" && /^https:\/\/files\.workspacex\.cn\//i.test(resolved)) {
          setDesktopDownloadUrl(resolved);
        }
      })
      .catch(() => {
        /* keep fallback installer URL */
      });
    return () => {
      active = false;
    };
  }, [edition]);
  const [showPwd, setShowPwd] = React.useState(false);
  const [signingIn, setSigningIn] = React.useState<"email" | "wechat" | null>(null);
  const submitting = signingIn !== null;
  const [email, setEmail] = React.useState(state === "invalid" ? LOGIN_BRAND.sampleEmail : "");
  const [password, setPassword] = React.useState(state === "invalid" ? "••••••••" : "");
  const [loginError, setLoginError] = React.useState<MessageKey | null>(null);
  const [verificationNeeded, setVerificationNeeded] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const [resendCooling, setResendCooling] = React.useState(false);
  const [resendStatus, setResendStatus] = React.useState<MessageKey | null>(null);
  React.useEffect(() => {
    if (!resendCooling) return;
    const timer = window.setTimeout(() => setResendCooling(false), AuthContract.AUTH_POLICY.resendCooldownSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooling]);
  const [forgot, setForgot] = React.useState(false);
  const [resetSent, setResetSent] = React.useState(false);
  const [resetEmail, setResetEmail] = React.useState("");
  const [resetSubmitting, setResetSubmitting] = React.useState(false);
  // Intentionally boolean rather than string | null so transport errors cannot
  // branch per email and re-open an account enumeration channel.
  const [resetFailed, setResetFailed] = React.useState(false);
  function clearServiceCredentials() {
    // WebKit may have autofilled the DOM without updating React state.
    if (passwordField.current) passwordField.current.value = "";
    setPassword("");
    setShowPwd(false);
    setLoginError(null);
    setSessionFailure(null);
    setVerificationNeeded(false);
    setResendStatus(null);
  }
  if (forgot) {
    return (
      <div className="flex flex-col gap-4" data-testid="login-forgot-panel">
        <button
          type="button"
          onClick={() => {
            setForgot(false);
            setResetSent(false);
            setResetFailed(false);
          }}
          data-testid="login-forgot-back"
          className="inline-flex items-center gap-1 self-start text-12 text-muted-foreground transition-colors duration-200 hover:text-background-foreground"
        >
          <ArrowLeft aria-hidden className="h-3.5 w-3.5" /> {t("ui.backToSignIn")}</button>
        <div className="flex flex-col gap-1">
          <h2 className="text-18 font-semibold">{t("ui.resetPassword")}</h2>
          <p className="text-13 text-muted-foreground">
            {t("auth.resetDescription", { hours: AUTH_POLICY.resetLinkHours })}
          </p>
        </div>
        {resetSent ? (
          <div
            role="status"
            data-testid="login-forgot-sent"
            className="flex flex-col gap-1 rounded-md border border-border bg-muted p-3"
          >
            <p className="text-13 font-medium">{t("ui.ifThisEmailIsRegisteredAResetEmailHasBeenSent")}</p>
            <p className="text-12 text-muted-foreground">
              {t("ui.resettingYourPasswordSignsOutAllDevicesAndInvalidatesYourOldPassword")}</p>
          </div>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (resetSubmitting || loginBlocked) return;
              setResetSubmitting(true);
              setResetFailed(false);
              try {
                const sent = await account.withVerifiedService(async expectedAccountOrigin => {
                  await requestPasswordReset(resetEmail, expectedAccountOrigin);
                  // Always enter the sent state on resolve regardless of whether the email exists.
                  setResetSent(true);
                });
                if (!sent) setForgot(false);
              } catch {
                // Do not inspect error status or reasonCode to avoid enumeration side channels.
                setResetFailed(true);
              } finally {
                setResetSubmitting(false);
              }
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-reset-email">{t("ui.accountEmail")}</Label>
              <Input
                id="login-reset-email"
                type="email"
                placeholder={LOGIN_BRAND.sampleEmail}
                value={resetEmail}
                onChange={(e) => setResetEmail(e.currentTarget.value)}
                data-testid="login-forgot-email"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={resetSubmitting || loginBlocked}
              data-testid="login-forgot-submit"
            >
              {resetSubmitting ? t("ui.sending") : t("ui.sendResetLink")}
            </Button>
            {resetFailed ? (
              <p data-testid="login-forgot-error" className="text-12 text-destructive">
                {t("ui.passwordResetIsUnavailablePleaseTryAgainLater")}
              </p>
            ) : null}
            <p className="text-11 text-muted-foreground">
              {t("ui.waitSecondsBetweenRequestsLimitPerDay")}</p>
          </form>
        )}
      </div>
    );
  }

  const handleLoginSubmit = async (method: "email" | "wechat" = "email") => {
    if (!hydrated || submitting || loginBlocked) return;
    const wechat = method === "wechat";
    if (wechat && (!account.scanWechat || resending)) return;
    // WKWebView can autofill without dispatching an input event. Snapshot the
    // visible fields before an async service check re-renders the controls.
    const address = wechat ? "" : (emailField.current?.value ?? email).trim();
    const secret = wechat ? "" : passwordField.current?.value ?? password;
    if (!wechat) {
      setEmail(address);
      setPassword(secret);
    }
    let installingSession = false;
    setSigningIn(method);
    setSessionFailure(null);
    setLoginError(null);
    setVerificationNeeded(false);
    setResendStatus(null);
    try {
      // Keep the service lock free while the user scans. Recheck the
      // region and the current session before redeeming the one-use code.
      const code = wechat ? await account.scanWechat?.() : null;
      if (wechat && (!code || !emailField.current)) return;
      await account.withVerifiedService(async expectedAccountOrigin => {
        const out = code
          ? await exchangeWechatCode(code, expectedAccountOrigin)
          : await login(address, secret, expectedAccountOrigin);
        // Other gateway origins don't share this page's Web Locks.
        if (account.hasGateway && (!(await account.stillSignedOutHere()) || !emailField.current)) return;
        installingSession = true;
        if (formNavigating) formNavigating.current = true;
        if (wechat || (account.hasGateway && typeof navigator.locks?.request === "function")) {
          await session.startSession(out, { expectedToken: null });
          if (getStoredSessionToken() !== out.sessionToken) throw new Error("Session changed");
        } else {
          await session.startSession(out);
        }
        recordLoginAccountHint({ userId: out.userId, method, email: wechat ? null : address });
        // Redirect to sanitized `?next=` deep link or default landing route after login.
        // Use a document navigation after the session's atomic localStorage commit.
        // It prevents a stale RSC prefetch from racing the new bearer/current-org pair.
        const verifiedProject = takeAidtVerification(out);
        window.location.assign(sanitizeReturnTo(next ?? verifiedProject));
      });
    } catch (e) {
      if (formNavigating) formNavigating.current = false;
      // Expand safe reasonCodes (unverified / locked); keep credential mismatch generic
      // and fall back to unavailable for transport or dependency failures.
      if (edition === "local" && installingSession) {
        setSessionFailure(e instanceof Error && e.message === "session_has_no_organization" ? "no-org" : "identity");
        setLoginError("ui.signInIsUnavailablePleaseTryAgainLater");
      } else if (wechat) {
        setLoginError("account.wechatFailed");
      } else if (isLoginRejected(e)) {
        setLoginError("ui.incorrectEmailOrPassword");
      } else if (isEmailNotVerified(e)) {
        setVerificationNeeded(true);
        setLoginError("ui.verifyYourEmailBeforeSigningInPleaseCheckYourInbox");
      } else if (isAccountLocked(e)) {
        setLoginError("auth.locked");
      } else {
        setLoginError("ui.signInIsUnavailablePleaseTryAgainLater");
      }
    } finally {
      // A region change in another window can cancel sign-in before the callback.
      setSigningIn(null);
    }
  };

  const form = (
    <form
      noValidate
      className="flex flex-col gap-5"
      data-testid="login-form"
      onSubmit={(e) => {
        e.preventDefault();
        void handleLoginSubmit();
      }}
    >
      {(account.regions || account.failed) && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="login-cloud-service">{t("shell.cloudAccount.label")}</Label>
          <select
            id="login-cloud-service"
            data-testid="login-cloud-service"
            className="h-9 w-full rounded-control border border-border bg-background px-3 text-13"
            disabled={!account.regions || submitting || resending || account.pending || session.status !== "anonymous"}
            value={account.service?.region ?? ""}
            onChange={event => {
              clearServiceCredentials();
              void account.select(event.currentTarget.value);
            }}
          >
            {!account.service && <option value="" disabled>{t("shell.cloudAccount.choose")}</option>}
            {account.regions && account.choices.map(key => (
              <option key={key} value={key}>
                {t(`shell.cloudAccount.${key}`)} · {new URL(account.regions![key]).host}
              </option>
            ))}
          </select>
          <p className="text-11 text-muted-foreground">
            {t(account.needsSelection ? "shell.cloudAccount.reselect" : "shell.cloudAccount.loginHint")}
          </p>
        </div>
      )}
      {account.failed && (
        <div role="alert" className="text-12 text-destructive">
          {t("shell.cloudAccount.failed")}{" "}
          <button type="button" className="underline" disabled={account.pending || submitting || resending}
            onClick={() => void account.refresh(clearServiceCredentials)}>{t("common.refresh")}</button>
          {account.sessionChanged && session.status === "anonymous" && (
            <button type="button" className="ml-3 underline" disabled={account.pending}
              onClick={async () => {
                clearServiceCredentials();
                await session.logout();
                await account.refresh(clearServiceCredentials);
              }}>{t("shell.cloudAccount.signOut")}</button>
          )}
        </div>
      )}
      {edition === "local" && session.status === "dependency-failed" && (
        <div role="alert" className="flex items-center gap-3 text-12">
          <button type="button" className="underline" onClick={() => void session.retry()}>{t("ui.retry")}</button>
          <button type="button" className="underline" onClick={() => void session.logout()}>{t("shell.cloudAccount.signOut")}</button>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="login-email">{t("ui.accountEmail")}</Label>
        <Input
          id="login-email"
          ref={emailField}
          type="email"
          autoComplete="email"
          placeholder={LOGIN_BRAND.sampleEmail}
          value={email}
          onChange={(e) => setEmail(e.currentTarget.value)}
          disabled={!hydrated || submitting || loginBlocked}
          data-testid="login-email"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="login-password">{t("ui.password")}</Label>
          <button
            type="button"
            onClick={() => setForgot(true)}
            data-testid="login-forgot-link"
            disabled={loginBlocked || submitting}
            className="text-12 text-brand-ink underline-offset-4 transition-colors duration-base hover:underline"
          >
            {t("ui.forgotPassword")}</button>
        </div>
        <div className="relative">
          <Input
            id="login-password"
            ref={passwordField}
            type={showPwd ? "text" : "password"}
            autoComplete="current-password"
            placeholder={t("ui.enterPassword")}
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleLoginSubmit();
              }
            }}
            className="pr-10"
            disabled={!hydrated || submitting || loginBlocked}
            data-testid="login-password"
          />
          <button
            type="button"
            onClick={() => setShowPwd((v) => !v)}
            aria-pressed={showPwd}
            aria-label={showPwd ? t("ui.hidePassword") : t("ui.showPassword")}
            data-testid="login-password-toggle"
            className="absolute inset-y-0 right-0 inline-flex items-center px-3 text-muted-foreground transition-colors duration-base hover:text-background-foreground"
          >
            {showPwd ? <EyeOff aria-hidden className="h-4 w-4" /> : <Eye aria-hidden className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        data-testid="login-submit"
        disabled={!hydrated || submitting || loginBlocked}
      >
        {signingIn === "email" ? t("ui.signingIn") : t("ui.signIn")}
      </Button>
      {hydrated
      && edition === "local"
      && typeof window !== "undefined"
      && (
        typeof (window as unknown as { workspaceXDesktop?: { signInLocalWorkspace?: () => Promise<unknown> } }).workspaceXDesktop?.signInLocalWorkspace === "function"
        || strictOfflineCore
      ) ? (
        <Button
          type="button"
          variant="outline"
          size="lg"
          data-testid="login-local-workspace-btn"
          disabled={submitting || loginBlocked}
          onClick={async () => {
            const bridge = (window as unknown as { workspaceXDesktop?: { signInLocalWorkspace?: () => Promise<unknown> } }).workspaceXDesktop;
            setSigningIn("email");
            setLoginError(null);
            try {
              const raw = typeof bridge?.signInLocalWorkspace === "function"
                ? await bridge.signInLocalWorkspace()
                : await fetch("/api/auth/login", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ email: "me@local.workspacex", password: "strict-offline-placeholder" }),
                  }).then((r) => (r.ok ? r.json() : null));
              const parsed = AuthContract.operations.login.out.safeParse(raw);
              if (!parsed.success) throw new Error("local_signin_unavailable");
              if (formNavigating) formNavigating.current = true;
              await session.startSession(parsed.data);
              window.location.assign(sanitizeReturnTo(next));
            } catch {
              if (formNavigating) formNavigating.current = false;
              setLoginError("ui.signInIsUnavailablePleaseTryAgainLater");
            } finally {
              setSigningIn(null);
            }
          }}
        >
          {locale === "en" ? "Enter Local Workspace" : "一键进入本机工作区"}
        </Button>
      ) : null}
      {account.scanWechat && !loginBlocked && (
        <WechatLoginButton
          testId="login-desktop-wechat"
          label={t(signingIn === "wechat" ? "account.wechatScanning" : "account.wechatLogin")}
          disabled={submitting || resending}
          onClick={() => void handleLoginSubmit("wechat")}
        />
      )}
      {loginError !== null ? (
        <p role="alert" data-testid="login-error" className="text-12 text-destructive">
          {sessionFailure === "no-org"
            ? (locale === "en" ? "This account has no available organization. Check your account region." : "当前账号没有可用组织，请核对账号服务所在地区。")
            : sessionFailure === "identity"
              ? (locale === "en" ? "Signed in, but organization verification failed. Check the connection and retry." : "账号验证已通过，但未能确认组织身份。请检查网络后重试。")
              : t(loginError, { minutes: AUTH_POLICY.lockDurationMinutes })}
        </p>
      ) : null}

      {verificationNeeded && (
        <div className="flex flex-col gap-2">
          <Button type="button" variant="primary" data-testid="login-verification-resend" disabled={loginBlocked || submitting || resending || resendCooling}
            onClick={async () => {
              if (loginBlocked || resending || resendCooling) return;
              setResending(true);
              setResendStatus(null);
              try {
                await account.withVerifiedService(async expectedAccountOrigin => {
                  await apiRequest(AuthContract.operations.resendEmailVerification.path, {
                    method: "POST", sessionToken: null, body: { email, password }, expectedAccountOrigin,
                  });
                  setResendCooling(true);
                  setResendStatus("ui.requestSubmittedCheckYourInboxForTheVerificationEmailOrTryAgainLater");
                });
              } catch (error) {
                setResendStatus(isAccountLocked(error) ? "ui.tooManyAttemptsPleaseTryAgainLater" : isLoginRejected(error) ? "ui.incorrectEmailOrPasswordCheckYourDetailsAndTryAgain" : "ui.couldNotSendTheVerificationEmailPleaseTryAgainLater");
              } finally { setResending(false); }
            }}>
            {resending ? t("ui.submitting") : resendCooling ? t("auth.resendWait", { seconds: AuthContract.AUTH_POLICY.resendCooldownSeconds }) : t("ui.resendVerificationEmail")}
          </Button>
          {resendStatus && <p role="status" className="text-12 text-muted-foreground">{t(resendStatus)}</p>}
        </div>
      )}

      {/* Third-party providers (D-02: visual placeholder, disabled in phase 1). */}
      {!loginBlocked && !account.service && children}
      <div className="flex items-center gap-3 py-1">
        <Separator className="flex-1" />
        <span className="text-11 text-muted-foreground">{t("ui.otherSignInOptionsComingSoon")}</span>
        <Separator className="flex-1" />
      </div>
      <div
        className={locale === "zh-CN" ? "grid grid-cols-3 gap-2" : "grid grid-cols-2 gap-2"}
        data-testid="login-providers"
      >
        {AUTH_PROVIDERS_LATER.filter((p) => locale === "zh-CN" || p.id !== "feishu").map((p) => (
          <Button
            key={p.id}
            type="button"
            variant="outline"
            disabled
            title={t("ui.comingSoon")}
            data-testid={`login-provider-${p.id}`}
          >
            {p.id === "feishu" ? t("auth.feishu") : p.label}
          </Button>
        ))}
      </div>

      {/*
        #547: Two new-user paths. Invited users enter via the admin activation link
        (POST /org-invites/activate) rather than a self-serve join button on login.
      */}
      <div
        className="flex flex-col gap-2 border-t border-border-subtle pt-4"
        data-testid="login-signup-paths"
      >
        <p className="text-13 text-muted-foreground">
          {t("ui.newHereCreateAnOrganizationAsItsFirstAdministrator")}{" "}
          <button
            type="button"
            onClick={() => window.location.assign("/auth/register")}
            data-testid="login-create-org"
            disabled={loginBlocked}
            className="font-medium text-brand-ink underline-offset-4 transition-colors duration-base motion-reduce:transition-none hover:underline"
          >
            {t("ui.createOrganization")}</button>
        </p>
        <p className="text-12 text-muted-foreground" data-testid="login-invited-hint">
          {t("auth.invited")}
        </p>
        {guestPreview && (
          <div className="pt-1">
            <a
              href="/home?guest=1"
              data-testid="login-guest-offline-btn"
              className="inline-flex items-center gap-1.5 rounded-control border border-border bg-panel px-3 py-1.5 text-12 font-medium text-foreground transition-colors duration-base hover:bg-muted"
            >
              {t("shell.entry.guestCoreCta")}
            </a>
          </div>
        )}
      </div>

      {edition !== "local" && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-11 text-muted-foreground"
          data-testid="login-region-desktop-footer"
        >
          <span className="inline-flex items-center gap-1" data-testid="login-region-indicator">
            <Globe aria-hidden className="h-3.5 w-3.5" />
            {(() => {
              const host = hydrated && typeof window !== "undefined" ? window.location.hostname : "";
              const isCn = host.endsWith(".cn") || (!host && locale === "zh-CN");
              const isLocal = host === "localhost" || host === "127.0.0.1";
              if (locale === "zh-CN") {
                return `当前区域：${isLocal ? "本地" : isCn ? "中国区" : "国际区"}`;
              }
              return `Region: ${isLocal ? "Local" : isCn ? "China" : "Global"}`;
            })()}
          </span>
          <a
            href={desktopDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="login-desktop-download"
            className="inline-flex items-center gap-1 font-medium text-brand-ink underline-offset-4 transition-colors duration-base hover:underline"
          >
            <Download aria-hidden className="h-3.5 w-3.5" />
            {locale === "zh-CN" ? "下载桌面客户端" : "Download Desktop App"}
          </a>
        </div>
      )}
    </form>
  );

  return (
    <StateShell
      state={state}
      className="flex flex-col gap-4"
      skeletonRows={4}
      emptyHint={t("ui.noAccountsYetCreateTheFirstAdministratorWithoutAnInvitationCode")}
      errors={{ form: t("ui.incorrectEmailOrPassword") }}
      depFailure={{ what: t("ui.authenticationOrEmailIsUnavailableYourEmailHasBeenKeptSoYouCanRetry") }}
      denial={{
        layer: "organization",
        reason: t("ui.thisAccountIsDisabledOrNoLongerAMemberContactYourOrganizationAdministrator"),
      }}
      successMessage={t("ui.signedInOpeningYourWorkspace")}
    >
      {form}
    </StateShell>
  );
}

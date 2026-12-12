"use client";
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
import { apiRequest } from "@/lib/api-client";
import { auth as AuthContract } from "@repo/contracts";
import { useSession } from "@/components/session/session-provider";
import { sanitizeReturnTo } from "@/lib/return-to";

/**
 * 登录表单（UC-1.1 R3/R8）——七态一律经 StateShell。
 *
 * - D-02：三个第三方按钮**保留视觉位但 disabled 并标 later**，旁注「即将开放」。
 * - 防枚举：`INVALID_CREDENTIAL` 只给一条「邮箱或密码不正确」，不区分邮箱不存在 / 密码错误。
 *   `EMAIL_NOT_VERIFIED` / `ACCOUNT_LOCKED` 不受此约束（`lib/auth.ts` 对应 helper 的注释解释了
 *   为什么），会展开成各自的具体文案；真正未识别的失败才落进「服务暂时不可用」兜底。
 * - `[忘记密码？]`（R8「原型待补」：按钮在、点了没屏）在此补出接线与后续屏。
 * - `[创建组织]` 进入真实 `/auth/register-open`（开放自助注册，issue #1929 起不再需要
 *   邀请码）注册与邮箱验证排队流程。
 * - #547：底部按**新用户身份**分岔成两条——开新组织走 `[创建组织]`；被已有组织邀请的人
 *   走管理员发出的激活链接（UC-1.6 / F10，`POST /org-invites/activate`）。后者是**说明**
 *   而不是入口，因为产品里并不存在「在登录页自助加入某组织」这条路径，见下方就地注释。
 */

/**
 * 找回密码请求发不出去时的**唯一**文案。抽成常量不是为了复用，是为了让
 * "再加一条别的文案"这个动作在代码里显眼——多一条按邮箱变化的文案，
 * 就等于把枚举信道从界面这一侧重新开出来。
 */


export function LoginForm({ state, next, children }: { state: UiState; next?: string; children?: React.ReactNode }) {
  const { t, locale } = useI18n();
  const session = useSession();
  // SSR controls must not accept edits before React can preserve their values.
  const [hydrated, setHydrated] = React.useState(false);
  React.useEffect(() => setHydrated(true), []);
  const [showPwd, setShowPwd] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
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
  /**
   * ⚠ 刻意是 `boolean` 而不是 `string | null`。存文案的字段迟早会被塞进
   * 按响应变化的文案，而**能变化的文案就是信道**。后端对存在与不存在的邮箱
   * 返回同一个 200，所以任何 reject 都只可能是传输层问题、与"这个邮箱是谁"无关；
   * 一个布尔位配一条固定文案，既诚实又没有分叉的位置。
   */
  const [resetFailed, setResetFailed] = React.useState(false);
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
          <div className="flex flex-col gap-3">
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
              variant="primary"
              size="lg"
              disabled={resetSubmitting}
              onClick={async () => {
                setResetSubmitting(true);
                setResetFailed(false);
                try {
                  await requestPasswordReset(resetEmail);
                  // ⚠ 这里**没有** `if (out.sent)` 之类的判断，也不该有：
                  // 契约的 out 是 `{ sent: literal(true) }`，唯一的成功形状。
                  // 只要请求 resolve 了就进同一个已发送态，无论邮箱是否注册。
                  setResetSent(true);
                } catch {
                  // 不看 error 的 status / reasonCode——看了就有分叉的机会。
                  setResetFailed(true);
                } finally {
                  setResetSubmitting(false);
                }
              }}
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
          </div>
        )}
      </div>
    );
  }

  const form = (
    <div className="flex flex-col gap-5" data-testid="login-form">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="login-email">{t("ui.accountEmail")}</Label>
        <Input
          id="login-email"
          type="email"
          placeholder={LOGIN_BRAND.sampleEmail}
          value={email}
          onChange={(e) => setEmail(e.currentTarget.value)}
          disabled={!hydrated || submitting}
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
            className="text-12 text-brand-ink underline-offset-4 transition-colors duration-base hover:underline"
          >
            {t("ui.forgotPassword")}</button>
        </div>
        <div className="relative">
          <Input
            id="login-password"
            type={showPwd ? "text" : "password"}
            placeholder={t("ui.enterPassword")}
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            className="pr-10"
            disabled={!hydrated || submitting}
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
        variant="primary"
        size="lg"
        data-testid="login-submit"
        disabled={!hydrated || submitting}
        onClick={async () => {
          if (!hydrated || submitting) return;
          setSubmitting(true);
          setLoginError(null);
          setVerificationNeeded(false);
          setResendStatus(null);
          try {
            const out = await login(email, password);
            await session.startSession(out);
            // 登录成功后默认进入「全部项目」——UC-1.1 R3 收口步骤；若带着 `?next=`
            // 深链过来（例如刷新画布模板后台管理页触发的会话恢复跳转），登录后
            // 回到原页而不是一律落到 `/projects`。见 `lib/return-to.ts`。
            // Use a document navigation after the session's atomic localStorage commit.
            // It prevents a stale RSC prefetch from racing the new bearer/current-org pair.
            window.location.assign(sanitizeReturnTo(next));
          } catch (e) {
            // ⚠ 401 不等于同一句话：`INVALID_CREDENTIAL` 之外的三个 reasonCode
            // 都是可以安全展开的具体原因（`lib/auth.ts` 每条 helper 的注释
            // 解释了为什么展开它们不重开 I-1 堵的枚举通道）。只有真正的传输层/
            // 依赖故障（`AUTH_SERVICE_UNAVAILABLE`、非 JSON 响应等）才落进兜底文案。
            if (isLoginRejected(e)) {
              setLoginError("ui.incorrectEmailOrPassword");
            } else if (isEmailNotVerified(e)) {
              setVerificationNeeded(true);
              setLoginError("ui.verifyYourEmailBeforeSigningInPleaseCheckYourInbox");
            } else if (isAccountLocked(e)) {
              setLoginError(
                "auth.locked",
              );
            } else {
              setLoginError("ui.signInIsUnavailablePleaseTryAgainLater");
            }
            setSubmitting(false);
          }
        }}
      >
        {submitting ? t("ui.signingIn") : t("ui.signIn")}
      </Button>
      {loginError !== null ? (
        <p data-testid="login-error" className="text-12 text-destructive">
          {t(loginError, { minutes: AUTH_POLICY.lockDurationMinutes })}
        </p>
      ) : null}

      {verificationNeeded && (
        <div className="flex flex-col gap-2">
          <Button variant="primary" data-testid="login-verification-resend" disabled={submitting || resending || resendCooling}
            onClick={async () => {
              if (resending || resendCooling) return;
              setResending(true);
              setResendStatus(null);
              try {
                await apiRequest(AuthContract.operations.resendEmailVerification.path, {
                  method: "POST", sessionToken: null, body: { email, password },
                });
                setResendCooling(true);
                setResendStatus("ui.requestSubmittedCheckYourInboxForTheVerificationEmailOrTryAgainLater");
              } catch (error) {
                setResendStatus(isAccountLocked(error) ? "ui.tooManyAttemptsPleaseTryAgainLater" : isLoginRejected(error) ? "ui.incorrectEmailOrPasswordCheckYourDetailsAndTryAgain" : "ui.couldNotSendTheVerificationEmailPleaseTryAgainLater");
              } finally { setResending(false); }
            }}>
            {resending ? t("ui.submitting") : resendCooling ? t("auth.resendWait", { seconds: AuthContract.AUTH_POLICY.resendCooldownSeconds }) : t("ui.resendVerificationEmail")}
          </Button>
          {resendStatus && <p role="status" className="text-12 text-muted-foreground">{t(resendStatus)}</p>}
        </div>
      )}

      {/* ── 分隔 · 第三方（D-02：保留视觉位但 disabled，phase-1 只走邮箱 + 密码）── */}
      {children}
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
        #547：两类新用户，之前只有第一类有入口。
        第二类给的是一句说明而不是按钮，因为受邀人的真实入场点是管理员发出的
        一次性激活链接（`POST /org-invites/activate`，见 org-invite.controller.ts），
        登录页这一侧没有、也不应该有一条「自助加入某组织」的路径——
        造一个可点按钮就等于发明一条不存在的注册流程。
        ⚠ 刻意不写「7 天」：链接时效的事实源在 `ORG_INVITE_LINK_VALIDITY_MS`，
        这里再抄一份就是第三处副本（mock/org-admin.ts 的 linkValidDays 已是第二处）。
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
            className="font-medium text-brand-ink underline-offset-4 transition-colors duration-base motion-reduce:transition-none hover:underline"
          >
            {t("ui.createOrganization")}</button>
        </p>
        <p className="text-12 text-muted-foreground" data-testid="login-invited-hint">
          {t("auth.invited")}
        </p>
        <div className="pt-1">
          <a
            href="/workspace/messages?guest=1"
            data-testid="login-guest-offline-btn"
            className="inline-flex items-center gap-1.5 rounded-control border border-border bg-panel px-3 py-1.5 text-12 font-medium text-foreground transition-colors duration-base hover:bg-muted"
          >
            {locale === "zh-CN"
              ? "免登录 · 本地离线体验（2D 白板 / 3D 空间）→"
              : "Continue Offline as Guest (2D Board / 3D Space) →"}
          </a>
        </div>
      </div>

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
          href="https://files.workspacex.cn/workspacex/"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="login-desktop-download"
          className="inline-flex items-center gap-1 font-medium text-brand-ink underline-offset-4 transition-colors duration-base hover:underline"
        >
          <Download aria-hidden className="h-3.5 w-3.5" />
          {locale === "zh-CN" ? "下载桌面客户端" : "Download Desktop App"}
        </a>
      </div>
    </div>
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

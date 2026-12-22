import { I18nText } from "@/lib/i18n/text";
import { StatePreviewSwitcher } from "@/components/state/state-shell";
import { resolvePreviewState, UI_STATE_LABEL } from "@/lib/ui-state";
import { AuthShell } from "@/components/entry/auth-shell";
import { WechatCallback, WechatLogin } from "@/components/entry/wechat-login";
import { LoginForm } from "@/components/entry/login-form";
import { LoginSessionGate } from "@/components/entry/login-session-gate";
import { LocalSessionHandoff } from "@/components/entry/local-session-handoff";

/**
 * 登录页（UC-1.1 R8「登录主屏」）——统一 `AuthShell`：左品牌栏（官方 logo）、右表单区。
 * 七态经 `?state=` 走完；交互（显示密码 / 忘记密码）下沉到 `LoginForm` 客户端组件。
 */
export default function LoginPage({
  searchParams,
}: {
  searchParams: { state?: string; next?: string; code?: string };
}) {
  const wechatAppId = process.env.WECHAT_APP_ID;
  const { state: nonce, code } = searchParams;
  // A cancelled scan may return the UUID alone. Preserve the named UI preview states.
  if (wechatAppId && typeof nonce === "string" && (code !== undefined || /^[a-f0-9-]{36}$/i.test(nonce))) {
    return <WechatCallback state={nonce} code={typeof code === "string" ? code : undefined} />;
  }
  const state = resolvePreviewState(searchParams.state);

  return (
    <LoginSessionGate next={searchParams.next}>
      <LocalSessionHandoff next={searchParams.next} />
      <AuthShell
        testId="login-main"
        title={<I18nText message="ui.signInToWorkspacex" />}
        description={<I18nText message="ui.useYourAccountEmail" />}
        aside={
          // 仅显式 state 预览链接显示调试工具；正常登录不混入开发控件。
          process.env.NODE_ENV === "production" || searchParams.state === undefined ? null : (
            <div className="flex flex-col gap-1">
              <StatePreviewSwitcher current={state} />
              <p className="text-10 text-muted-foreground">
                当前状态：<strong className="text-background-foreground">{UI_STATE_LABEL[state]}</strong>
              </p>
            </div>
          )
        }
      >
        <LoginForm state={state} next={searchParams.next}>
          {wechatAppId && <WechatLogin appId={wechatAppId} next={searchParams.next} />}
        </LoginForm>
      </AuthShell>
    </LoginSessionGate>
  );
}

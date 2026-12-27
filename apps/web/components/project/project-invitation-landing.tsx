"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { auth as authContract } from "@repo/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOptionalSession } from "@/components/session/session-provider";
import { ApiError, getStoredSessionToken } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import { rememberAidtVerification } from "@/lib/aidt-invitation-return";
import { contractFieldIssues } from "@/lib/auth";
import {
  previewInvitation, acceptInvitation, activateInvitation, describeInvitationFailure,
  projectInvitationReasonText, PROJECT_INVITATION_TOKEN_PARAM,
  type PreviewInvitationOut, type AcceptInvitationOut, type ActivateInvitationOut,
} from "@/lib/live-project-invitations";

const JOIN_PATH = "/projects/join";

type Phase =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "unavailable"; message: string }
  | { kind: "ready"; preview: PreviewInvitationOut; viewerId?: string }
  | { kind: "verify"; email: string; projectId: string; aidt: boolean }
  | { kind: "entering" };

/**
 * 通用项目邀请落地页（#4788）：`/projects/join?invite=<token>`（工作坊的 `?t=` 由
 * `project-join-screen.tsx` 承接，互不相干）。先 `preview`（匿名可调、带会话时按会话给下一步），再按
 * `nextStep` 分支：直接加入 / 已在项目里 / 邮箱不符 / 去登录 / 注册（建号 + 入组织 + 入项目）。
 * 「邀请无效」只有一种说法，不区分原因。
 */
export function ProjectInvitationLanding({ token, aidt: entryHint = false }: { token: string | null; aidt?: boolean }) {
  const { locale } = useI18n();
  const en = locale === "en";
  const router = useRouter();
  const session = useOptionalSession();
  const status = session?.status ?? "loading";
  const viewerId = session?.session?.userId;
  const [phase, setPhase] = React.useState<Phase>({ kind: "loading" });
  const startedRef = React.useRef(false);

  // The URL hint is only for the back link on an invalid invitation.
  const aidt = phase.kind === "ready" ? phase.preview.autoJoin === true : phase.kind === "verify" && phase.aidt;
  const projectPath = (id: string) => (aidt ? "/aidt/" : "/projects/") + encodeURIComponent(id);
  const selfUrl = `${JOIN_PATH}?${PROJECT_INVITATION_TOKEN_PARAM}=${encodeURIComponent(token ?? "")}${aidt ? "&entry=aidt" : ""}`;
  const loginUrl = `/login?next=${encodeURIComponent(selfUrl)}`;

  React.useEffect(() => {
    if (status === "loading" || startedRef.current) return;
    startedRef.current = true;
    if (!token) { setPhase({ kind: "invalid" }); return; }
    previewInvitation(token)
      .then(preview => {
        if (!preview.valid || !preview.nextStep) { setPhase({ kind: "invalid" }); return; }
        setPhase({ kind: "ready", preview, viewerId });
      })
      .catch((e: unknown) => setPhase({ kind: "unavailable", message: describeInvitationFailure(e, locale) }));
  }, [status, token, viewerId, locale]);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-3 p-6" data-testid="project-join-invitation">
      <span className="text-11 font-medium uppercase tracking-widest text-muted-foreground">WorkspaceX</span>
      <h1 className="text-16 font-semibold">{en ? "Join project" : "加入项目"}</h1>
      {phase.kind === "loading" && (
        <p className="text-12 text-muted-foreground" data-testid="project-join-loading">{en ? "Checking invitation…" : "正在确认邀请…"}</p>
      )}
      {phase.kind === "invalid" && (
        <>
          <p className="text-12 leading-relaxed text-destructive" data-testid="project-join-invalid">
            {projectInvitationReasonText("INVITATION_INVALID", locale)}
          </p>
          <div>
            <Button asChild size="sm" variant="outline" data-testid="project-join-home">
              <a href={entryHint ? "/aidt" : "/projects"}>{en ? "Back to home" : "回到首页"}</a>
            </Button>
          </div>
        </>
      )}
      {phase.kind === "unavailable" && (
        <>
          <p role="alert" className="text-12 text-destructive" data-testid="project-join-unavailable">{phase.message}</p>
          <div>
            <Button size="sm" variant="outline" onClick={() => window.location.reload()} data-testid="project-join-reload">{en ? "Retry" : "重试"}</Button>
          </div>
        </>
      )}
      {phase.kind === "entering" && (
        <p className="text-12 text-muted-foreground" data-testid="project-join-entering">{en ? "Opening your project…" : "已加入，正在进入项目…"}</p>
      )}
      {phase.kind === "verify" && (
        <div className="flex flex-col gap-2" data-testid="project-join-verify">
          <p className="text-12 leading-relaxed">
            {en ? "Your account was created and added to this project. Open the verification email sent to " : "账号已创建，你也已经加入这个项目。我们给 "}
            <strong className="break-all">{phase.email}</strong>
            {en ? " to finish signing in." : " 发了一封验证邮件，请先点开邮件里的链接完成验证，然后再登录。"}
          </p>
          <div>
            <Button asChild size="sm" variant="primary" data-testid="project-join-verify-login">
              <a href={aidt ? `/login?next=${encodeURIComponent(projectPath(phase.projectId))}` : "/login"}>{en ? "Sign in" : "去登录"}</a>
            </Button>
          </div>
        </div>
      )}
      {aidt && phase.kind === "ready" && !phase.viewerId && phase.preview.nextStep !== "email_mismatch" && (
        <p className="text-13 leading-relaxed text-muted-foreground">
          {en ? "Sign in or register to automatically join this AIDT project and its organization."
            : "登录或注册后将自动加入这个 AIDT 项目及其所属组织。"}
        </p>
      )}
      {phase.kind === "ready" && token !== null && (
        <ReadyBody
          token={token}
          preview={phase.preview}
          aidt={aidt}
          viewerId={phase.viewerId}
          loginUrl={loginUrl}
          onEntering={() => setPhase({ kind: "entering" })}
          onVerify={(email, out) => {
            if (aidt) rememberAidtVerification(out);
            setPhase({ kind: "verify", email, projectId: out.projectId, aidt });
          }}
          onInvalid={() => setPhase({ kind: "invalid" })}
          goProject={(projectId) => router.replace(projectPath(projectId))}
          goLogin={() => router.replace(loginUrl)}
        />
      )}
    </div>
  );
}

function Headline({ preview }: { preview: PreviewInvitationOut }) {
  const en = useI18n().locale === "en";
  return (
    <p className="text-12 leading-relaxed" data-testid="project-join-headline">
      <strong>{preview.inviterName ?? (en ? "Someone" : "有人")}</strong>
      {en ? " invited you to join " : " 邀请你加入项目 "}
      <strong>{en ? preview.projectName ?? "Untitled project" : `「${preview.projectName ?? "未命名项目"}」`}</strong>{en ? "." : "。"}
    </p>
  );
}

function ReadyBody({ aidt, viewerId, token, preview, loginUrl, onEntering, onVerify, onInvalid, goProject, goLogin }: {
  aidt: boolean;
  viewerId?: string;
  token: string;
  preview: PreviewInvitationOut;
  loginUrl: string;
  onEntering: () => void;
  onVerify: (email: string, out: ActivateInvitationOut) => void;
  onInvalid: () => void;
  goProject: (projectId: string) => void;
  goLogin: () => void;
}) {
  const session = useOptionalSession();
  const en = useI18n().locale === "en";
  const step = preview.nextStep;

  if (step === "accept" || step === "already_member") {
    // A visible parent document can still contain a hidden iframe.
    if (aidt && window.top !== window.self) {
      return <Button asChild size="sm" variant="primary">
        <a href={window.location.href} target="_blank" rel="noopener noreferrer">
          {en ? "Open invitation in a new tab" : "在新标签页打开邀请"}
        </a>
      </Button>;
    }
    if (aidt && (!viewerId || session?.status === "anonymous" || (session?.session && session.session.userId !== viewerId))) {
      return <Button asChild size="sm" variant="primary" data-testid="project-join-login">
        <a href={loginUrl}>{en ? "Sign in and join" : "登录并加入项目"}</a>
      </Button>;
    }
    return <AcceptBlock token={token} preview={preview} onEntering={onEntering} onInvalid={onInvalid} goProject={goProject} />;
  }
  if (step === "email_mismatch") {
    return (
      <div className="flex flex-col gap-3" data-testid="project-join-mismatch">
        <Headline preview={preview} />
        <p className="text-12 leading-relaxed text-destructive">
          {en ? "This invitation was sent to " : "这条邀请发给了 "}
          <strong className="break-all" data-testid="project-join-mismatch-email">{preview.invitedEmail ?? (en ? "another email" : "另一个邮箱")}</strong>
          {en ? ". Please sign out and use the invited account." : "，和你当前登录的账号不是同一个。请退出后，用收到邀请的邮箱账号登录。"}
        </p>
        <div>
          <Button size="sm" variant="primary" data-testid="project-join-switch-account"
            onClick={() => { void (session ? session.logout() : Promise.resolve()).finally(goLogin); }}>
            {en ? "Switch accounts" : "退出并切换账号"}
          </Button>
        </div>
      </div>
    );
  }
  // login / register / login_or_register：未登录的三种
  return (
    <AnonymousBlock aidt={aidt} token={token} preview={preview} loginUrl={loginUrl}
      onEntering={onEntering} onVerify={onVerify} onInvalid={onInvalid} goProject={goProject} goLogin={goLogin} />
  );
}

async function ensureProjectOrganization(session: ReturnType<typeof useOptionalSession>, orgId: string) {
  if (!session?.session || orgId === session.session.currentOrgId) return;
  if (session.session.orgIds.includes(orgId)) {
    await session.switchOrganization(orgId);
  } else {
    await session.switchOrganization(orgId, "accepted-invitation");
  }
}

function AcceptBlock({ token, preview, onEntering, onInvalid, goProject }: {
  token: string; preview: PreviewInvitationOut; onEntering: () => void; onInvalid: () => void; goProject: (id: string) => void;
}) {
  const session = useOptionalSession();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const { locale } = useI18n();
  const already = preview.nextStep === "already_member";
  const autoJoin = preview.autoJoin === true;
  const en = locale === "en";
  const started = React.useRef(false);
  const accepted = React.useRef<{ out: AcceptInvitationOut; session: typeof session; token: string | null } | null>(null);
  const mounted = React.useRef(false);
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const accept = React.useCallback(async () => {
    if (started.current) return;
    started.current = true;
    setBusy(true); setError(null);
    try {
      const initialToken = getStoredSessionToken();
      // A failed switch can temporarily hide the session. Reuse its guarded switch only for the same account.
      const current = accepted.current?.session ?? session;
      if (autoJoin && (!current?.session || (initialToken && initialToken !== current.session.sessionToken)
        || (accepted.current && accepted.current.token !== initialToken))) {
        throw new ApiError(401, null, {});
      }
      // A successful accept may consume a single-use token. Retry a failed organization switch on its own.
      const out = accepted.current?.out ?? await acceptInvitation(token);
      if (!mounted.current) return;
      if (autoJoin && getStoredSessionToken() !== initialToken) throw new ApiError(401, null, {});
      if (autoJoin) accepted.current = { out, session: current, token: initialToken };
      await ensureProjectOrganization(current, out.orgId);
      if (!mounted.current) return;
      onEntering();
      goProject(out.projectId);
    } catch (e) {
      if (e instanceof ApiError && e.reasonCode === "INVITATION_INVALID") { onInvalid(); return; }
      setError(describeInvitationFailure(e, locale));
      setBusy(false);
    }
  }, [session, token, goProject, onEntering, onInvalid, locale, autoJoin]);

  React.useEffect(() => {
    if (!autoJoin || started.current || session?.status !== "authenticated") return;
    // A prefetched or prerendered invitation must never join someone in the background.
    const joinWhenVisible = () => {
      if (document.visibilityState === "visible") void accept();
    };
    joinWhenVisible();
    document.addEventListener("visibilitychange", joinWhenVisible);
    return () => document.removeEventListener("visibilitychange", joinWhenVisible);
  }, [autoJoin, accept, session?.status]);

  function retry() {
    if (autoJoin && !session?.session && !accepted.current) { window.location.reload(); return; }
    started.current = false;
    void accept();
  }

  return (
    <div className="flex flex-col gap-3" data-testid={already ? "project-join-already" : "project-join-accept"}>
      <Headline preview={preview} />
      {already && <p className="text-12 text-muted-foreground">{en ? "You already belong to this project." : "你已经在这个项目里了。"}</p>}
      {autoJoin && !error ? (
        <p role="status" className="text-12 text-muted-foreground" data-testid="project-join-automatic">
          {already ? (en ? "Opening your project…" : "正在进入项目…") : (en ? "Joining…" : "正在加入项目…")}
        </p>
      ) : <div>
        <Button size="sm" variant="primary" disabled={busy} onClick={() => error ? retry() : void accept()}
          data-testid={autoJoin ? "project-join-retry" : already ? "project-join-open" : "project-join-accept-button"}>
          {autoJoin ? (en ? "Retry" : "重试") : busy ? (en ? "Joining…" : "加入中…") : already ? (en ? "Open project" : "进入项目") : (en ? "Join project" : "加入项目")}
        </Button>
      </div>}
      {error !== null && <p role="alert" className="text-11 text-destructive" data-testid="project-join-error">{error}</p>}
    </div>
  );
}

function AnonymousBlock({ aidt, token, preview, loginUrl, onEntering, onVerify, onInvalid, goProject, goLogin }: {
  aidt: boolean; token: string; preview: PreviewInvitationOut; loginUrl: string;
  onEntering: () => void; onVerify: (email: string, out: ActivateInvitationOut) => void; onInvalid: () => void;
  goProject: (id: string) => void; goLogin: () => void;
}) {
  const en = useI18n().locale === "en";
  const step = preview.nextStep;
  const canRegister = step === "register" || step === "login_or_register";
  const [formOpen, setFormOpen] = React.useState(step === "register");
  return (
    <div className="flex flex-col gap-3" data-testid="project-join-anonymous">
      <Headline preview={preview} />
      {step === "login" && (
        <p className="text-12 text-muted-foreground" data-testid="project-join-login-hint">
          {en ? "An account already exists. Sign in to join." : "这个邮箱已经有账号了，登录后就能加入。"}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant={formOpen ? "outline" : "primary"} data-testid="project-join-login">
          <a href={loginUrl} onClick={aidt ? e => { e.preventDefault(); goLogin(); } : undefined}>
            {aidt ? (en ? "Sign in and join" : "登录并加入项目") : (en ? "Sign in" : "登录")}
          </a>
        </Button>
        {canRegister && !formOpen && (
          <Button size="sm" variant="outline" onClick={() => setFormOpen(true)} data-testid="project-join-register-open">
            {en ? "Create an account" : "没有账号？注册"}
          </Button>
        )}
      </div>
      {canRegister && formOpen && (
        <RegisterForm aidt={aidt} token={token} preview={preview} loginUrl={loginUrl}
          onEntering={onEntering} onVerify={onVerify} onInvalid={onInvalid} goProject={goProject} goLogin={goLogin} />
      )}
    </div>
  );
}

function RegisterForm({ aidt, token, preview, onEntering, onVerify, onInvalid, goProject, goLogin }: {
  aidt: boolean;
  token: string; preview: PreviewInvitationOut; loginUrl: string;
  onEntering: () => void; onVerify: (email: string, out: ActivateInvitationOut) => void; onInvalid: () => void;
  goProject: (id: string) => void; goLogin: () => void;
}) {
  const session = useOptionalSession();
  const { locale } = useI18n();
  const en = locale === "en";
  const emailKind = preview.kind === "email";
  const [email, setEmail] = React.useState(preview.invitedEmail ?? "");
  const [name, setName] = React.useState("");
  const [pwd, setPwd] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [pwdError, setPwdError] = React.useState<string | null>(null);
  const [error, setError] = React.useState<{ message: string; needLogin: boolean } | null>(null);

  const canSubmit = !busy && name.trim().length > 0 && pwd.length > 0 && (emailKind || email.trim().length > 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true); setError(null); setPwdError(null);
    const initialToken = getStoredSessionToken();
    try {
      const input = { token, name: name.trim(), password: pwd, ...(emailKind ? {} : { email: email.trim() }) };
      const out = aidt ? await activateInvitation(input, "aidt") : await activateInvitation(input);
      if (out.verificationRequired || out.session === null) {
        onVerify(emailKind ? (preview.invitedEmail ?? email.trim()) : email.trim(), out);
        return;
      }
      if (session === null || getStoredSessionToken() !== initialToken) {
        // 没有会话容器，或在提交期间本机登录态变了：不覆盖别人的登录，引导去登录。
        setError({ message: en ? "Account created. Sign in using your email and password." : "账号已创建。请用刚设置的邮箱和密码登录。", needLogin: true });
        setBusy(false);
        return;
      }
      await session.startSession(out.session, { expectedToken: initialToken });
      onEntering();
      goProject(out.projectId);
    } catch (err) {
      setBusy(false);
      const issues = contractFieldIssues(err);
      if (issues?.some((i) => i.path === "profile.password" || i.path === "password")) {
        setPwdError(en ? `Use at least ${authContract.AUTH_POLICY.passwordMinLen} characters and avoid known compromised passwords.` : `密码不符合要求：至少 ${authContract.AUTH_POLICY.passwordMinLen} 位，且不能是常见泄露口令。`);
        return;
      }
      if (err instanceof ApiError) {
        if (err.reasonCode === "INVITATION_INVALID") { onInvalid(); return; }
        if (err.reasonCode === "LOGIN_REQUIRED") {
          setError({ message: projectInvitationReasonText("LOGIN_REQUIRED", locale), needLogin: true });
          return;
        }
      }
      if (err instanceof Error && !(err instanceof ApiError)) {
        // startSession 失败：账号已建好，只是本机没能自动登录。
        setError({ message: en ? "Account created. Sign in using your email and password." : "账号已创建，但自动登录没有完成。请用刚设置的邮箱和密码登录。", needLogin: true });
        return;
      }
      setError({ message: describeInvitationFailure(err, locale), needLogin: false });
    }
  }

  return (
    <form className="flex flex-col gap-3 rounded-control border border-border p-3" onSubmit={(e) => void submit(e)} noValidate data-testid="project-join-register-form">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="project-join-email">{en ? "Email" : "邮箱"}</Label>
        <Input id="project-join-email" type="email" value={email} readOnly={emailKind} disabled={busy}
          onChange={(e) => setEmail(e.currentTarget.value)} placeholder="name@example.com" data-testid="project-join-email" />
        {!emailKind && (
          <p className="text-10 text-muted-foreground">{en ? "Verify your email before signing in. We will send a verification link." : "我们会给这个邮箱发验证邮件，验证后才能登录。"}</p>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="project-join-name">{en ? "Name" : "姓名"}</Label>
        <Input id="project-join-name" value={name} disabled={busy} onChange={(e) => setName(e.currentTarget.value)}
          placeholder={en ? "Your name" : "你的名字"} data-testid="project-join-name" />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="project-join-pwd">{en ? "Set password" : "设置密码"}</Label>
        <Input id="project-join-pwd" type="password" value={pwd} disabled={busy} aria-invalid={pwdError !== null}
          onChange={(e) => { setPwd(e.currentTarget.value); setPwdError(null); }}
          placeholder={en ? `At least ${authContract.AUTH_POLICY.passwordMinLen} characters` : `至少 ${authContract.AUTH_POLICY.passwordMinLen} 位`} data-testid="project-join-pwd" />
        {pwdError !== null && <p role="alert" className="text-10 text-destructive" data-testid="project-join-pwd-error">{pwdError}</p>}
      </div>
      {error !== null && (
        <div role="alert" className="flex flex-col gap-2" data-testid="project-join-register-error">
          <p className="text-12 text-destructive">{error.message}</p>
          {error.needLogin && (
            <div>
              <Button type="button" size="sm" variant="outline" onClick={goLogin} data-testid="project-join-goto-login">{en ? "Sign in" : "去登录"}</Button>
            </div>
          )}
        </div>
      )}
      <Button type="submit" size="md" variant="primary" disabled={!canSubmit} data-testid="project-join-register-submit">
        {busy ? (en ? "Creating account…" : "创建中…") : (en ? "Create account and join" : "创建账号并加入项目")}
      </Button>
    </form>
  );
}

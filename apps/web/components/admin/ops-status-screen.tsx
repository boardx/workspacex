"use client";
import { OperatorSessionBoundary } from "./operator-session-boundary";
import * as React from "react";
import { auth, systemErrorLogs } from "@repo/contracts";
import { useI18n } from "@/lib/i18n/provider";
import { ConsumptionSettingsPanel } from "./consumption-settings-panel";
import { Activity, ChartColumn, CircleOff, Clock, Loader2, Send } from "lucide-react";
import { Tabs, TabsList, TabsContent } from "@/components/ui/tabs";
import { PlatformLink, PlatformTab } from "./platform-controls";
import { AdminScreen } from "./admin-screen";
import { ServiceAlertSettings } from "./service-alert-settings";
import { PlatformExtractionSettingPanel } from "./platform-extraction-setting-panel";
import { ConsolidationSettingPanel, ExtractionSloPanel } from "./memory-ops-panels";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { sendTestEmail, type SendTestEmailOut } from "@/lib/live-system-errors";
import { inspectPasswordResetThrottle, type InspectPasswordResetThrottleOut } from "@/lib/auth";
import { useOperatorPanel } from "./use-operator-panel";
import { getServiceUptimeStatus, type UptimeBucket } from "@/lib/system-uptime";
import { translate } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";
import type { UiState } from "@/lib/ui-state";

/**
 * OPS-1 —— 平台后台「运营状态」屏。
 *
 * 2026-09-03 人类反馈：「测试邮件的功能不要放在系统异常下面，放到平台后台的一个
 * 新的菜单叫运营状态」——原来挂在「反馈与迭代 → 系统异常」tab 顶部的 `TestMailPanel`
 * 搬到这里独立成一个入口。它不是"反馈"（没有提交人、没有分诊动作），是运维自查
 * 这个部署本身是否健康的工具，混在反馈收件箱里语义不对。
 *
 * 2026-09-04（issue #2632）新增「忘记密码限流状态」——一次真实支持事故的直接产物：
 * 两个账号先后反馈"忘记密码收不到邮件"，`requestPasswordReset` 对已注册但正在冷却/
 * 超过每日上限的邮箱会**无声跳过发信**（这是 I-1 防枚举要求的行为，不是 bug），但
 * 此前没有任何入口能确认"是不是卡在这里"——包括这次会话在内的每一个人都只能猜，
 * 直到有人手工查了数据库。这块面板把 `requestPasswordReset` 决定要不要发信之前看的
 * 那几个数字（是否注册、过去 24 小时发起次数、是否在冷却）直接摆出来，不用再猜。
 *
 * 以后其他运营自查工具（部署健康、依赖探活……）按同一模式加进来，不需要再挪一次菜单。
 *
 * 2026-09-04（issue #2645）新增「服务可用性」面板——反馈来源：后台「反馈与迭代」，
 * 反馈 ID `153f6e8f-09a6-4596-95c5-ec5a65638644`。后台定时 worker 每 60 秒 ping 一次
 * 探活目标（默认 Dev app，见 `apps/api/.../service-uptime-config.ts` 的
 * `DEV_APP_UPTIME_URL`），这块面板把最近一批探活结果画成红绿 bar，并给出精确到
 * 小数点后两位的可用性百分比——不是四舍五入到整数，需求原文明确要"确切的百分比"。
 *
 * 2026-09-26（issue #4247）新增「记忆抽取（整个部署）」面板——PR #4200 把部署级抽取开关
 * 搬进库后的平台管理入口，见 `platform-extraction-setting-panel.tsx` 头注。
 *
 * 2026-09-27（issue #4365，S8）紧挨着它加「记忆抽取 SLO」（p95 延迟 / 失败率 / 卡住的租约，超阈值出横幅）与
 * 「记忆整合（整个部署）」开关（默认关），见 `memory-ops-panels.tsx` 头注。
 */
export function OpsStatusScreen(props: { state: UiState }) {
  return <OperatorSessionBoundary><OperationsBody {...props} /></OperatorSessionBoundary>;
}

function operationsTab(value: string | null) {
  return value === "mail" || value === "cost" || value === "memory" ? value : "uptime";
}

function OperationsBody({ state }: { state: UiState }) {
  const { t } = useI18n();
  const [tab, setTab] = React.useState<ReturnType<typeof operationsTab>>("uptime");
  React.useEffect(() => {
    const restore = () => setTab(operationsTab(new URLSearchParams(window.location.search).get("tab")));
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function selectTab(value: string) {
    const next = operationsTab(value);
    if (next === tab) return;
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.pushState(window.history.state, "", url);
    setTab(next);
  }
  return (
    <AdminScreen
      state={state}
      moduleLabel={t("platformOps.title")}
      title={t("platformOps.title")}
      titleAside={<>
        <PlatformLink href="/status"><Activity aria-hidden className="h-4 w-4" />{t("serviceStatus.title")}</PlatformLink>
        <PlatformLink href="/platform-admin/telemetry"><Send aria-hidden className="h-4 w-4" />{t("adminNavigation.item.telemetry")}</PlatformLink>
      </>}
      liveBacked
      hideOrgIdentity
      intro={t("platformOps.intro")}
      emptyHint={t("platformOps.empty")}
      denialReason={t("platformOps.denial")}
      successMessage={t("platformOps.success")}
    >
      <Tabs value={tab} onValueChange={selectTab} className="min-w-0">
        <TabsList aria-label={t("platformOps.title")} className="flex flex-wrap gap-x-3 sm:gap-x-6">
          <PlatformTab value="uptime">{t("platformOps.uptime.title")}</PlatformTab>
          <PlatformTab value="mail">{t("platformOps.mailTab")}</PlatformTab>
          <PlatformTab value="cost">{t("platformOps.usageTab")}</PlatformTab>
          <PlatformTab value="memory">{t("platformOps.memoryTab")}</PlatformTab>
        </TabsList>
        {/* Keep drafts, receipts and in-flight operations owned by the same panel across tab changes. */}
        <TabsContent value="uptime" forceMount className="mt-5 space-y-5 data-[state=inactive]:hidden">
          <ServiceUptimePanel />
          <ServiceAlertSettings />
        </TabsContent>
        <TabsContent value="mail" forceMount className="mt-5 grid min-w-0 items-start gap-5 data-[state=inactive]:hidden xl:grid-cols-2">
          <TestMailPanel />
          <PasswordResetThrottlePanel />
        </TabsContent>
        <TabsContent value="cost" forceMount className="mt-5 min-w-0 space-y-4 data-[state=inactive]:hidden">
          <p className="text-13 text-muted-foreground">{t("platformOps.marketNote")}</p>
          <ConsumptionSettingsPanel market="cn" />
          <PlatformLink href="/platform-admin/configuration">{t("platformOps.usageLink")}</PlatformLink>
        </TabsContent>
        <TabsContent value="memory" forceMount className="mt-5 grid min-w-0 items-start gap-5 data-[state=inactive]:hidden xl:grid-cols-2">
          <PlatformExtractionSettingPanel />
          <ConsolidationSettingPanel />
          <div className="min-w-0 xl:col-span-2"><ExtractionSloPanel /></div>
        </TabsContent>
      </Tabs>
    </AdminScreen>
  );
}

// Keep connection failures semantic so a locale change never needs to replay an operation.
function describeFailure(err: unknown): string | { kind: "network" | "unknown" } {
  if (err instanceof ApiError) return err.reasonCode ?? `http_${err.status}`;
  if (err instanceof TypeError) return { kind: "network" };
  return { kind: "unknown" };
}

function failureReason(reason: ReturnType<typeof describeFailure>, locale: Locale): string {
  return typeof reason === "string" ? reason : translate(locale, reason.kind === "network" ? "platformOps.network" : "platformOps.failed");
}

/** 冷却以秒计，显示到分钟可能让管理员过早重试。 */
function formatTime(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}:${String(d.getSeconds()).padStart(2, "0")}`;
}

function DiagnosticEmailForm({ action, pending, onEdit, run }: {
  action: "mail" | "throttle";
  pending: boolean;
  onEdit: () => void;
  run: (email: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const id = React.useId();
  const [email, setEmail] = React.useState("");
  const [checked, setChecked] = React.useState(false);
  const inFlight = React.useRef(false);
  const input = React.useRef<HTMLInputElement>(null);
  const mail = action === "mail";
  const target = email.trim();
  const valid = mail
    ? systemErrorLogs.operations.sendTestEmail.in.safeParse(target ? { to: target } : {}).success
    : auth.operations.inspectPasswordResetThrottle.in.safeParse({ email: target }).success;
  const invalid = checked && !valid;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (inFlight.current || pending) return;
    if (!valid) {
      setChecked(true);
      input.current?.focus();
      return;
    }
    inFlight.current = true;
    try { await run(target); } finally { inFlight.current = false; }
  };

  return (
    <form noValidate onSubmit={submit} aria-label={t(mail ? "platformOps.mail.title" : "platformOps.throttle.title")}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input} spellCheck={false} autoCapitalize="none" autoCorrect="off"
          value={email} readOnly={pending} required={!mail} autoComplete="off"
          onBlur={() => setChecked(true)}
          onChange={(e) => { setEmail(e.target.value); if (!e.target.value.trim()) setChecked(false); onEdit(); }}
          placeholder={t(mail ? "platformOps.mail.placeholder" : "platformOps.throttle.placeholder")}
          aria-label={t(mail ? "platformOps.mail.recipient" : "platformOps.throttle.email")}
          aria-invalid={invalid} aria-describedby={invalid ? id : undefined}
          type="email"
          data-testid={mail ? "admin-ops-status-test-mail-to" : "admin-ops-status-reset-throttle-email"}
          className="h-8 w-80 max-w-full rounded-md border border-border-subtle bg-card px-2.5 text-12 aria-[invalid=true]:border-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button type="submit" size="sm" variant="primary" disabled={pending || (!mail && !target)}
          data-testid={mail ? "admin-ops-status-test-mail-send" : "admin-ops-status-reset-throttle-check"}>
          {pending && <Loader2 aria-hidden className="h-3 w-3 animate-spin" />}
          {pending ? t(mail ? "platformOps.mail.sending" : "platformOps.throttle.checking")
            : t(mail ? "platformOps.mail.send" : "platformOps.throttle.check")}
        </Button>
        {email && <Button type="button" size="sm" variant="outline" disabled={pending}
          onClick={() => { setEmail(""); setChecked(false); onEdit(); input.current?.focus(); }}>
          {t(mail ? "platformOps.clearMail" : "platformOps.clearThrottle")}
        </Button>}
      </div>
      {invalid && <p role="alert" id={id} className="mt-1 text-12 text-destructive">{t("platformOps.invalidEmail")}</p>}
    </form>
  );
}

type TestMailState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; out: SendTestEmailOut }
  | { kind: "failed"; reasonCode: ReturnType<typeof describeFailure>; category: string | null };

/**
 * 「测试邮件」——人类 2026-09-02 要求：后台要能验证邮件发不发得出。走的是生产同一条
 * 事务邮件通路（`POST /system/mail/test`，见契约头注），不是另一套测试通路；失败
 * 如实报契约码 + 适配器归好类的 `category`，成功报收件人与供应商回执 id。
 *
 * ⚠ 与旧位置（「反馈与迭代 → 系统异常」tab）不同，这里没有先读一次系统异常列表来
 *   判断"当前账号是不是平台运维"——`sendTestEmail` 本身就是同一道超管门，非运维账号
 *   点发送会收到 `NOT_PLATFORM_SUPERUSER`，下面单独渲染成一句说明，不是让它落进
 *   通用失败文案。
 */
function TestMailPanel() {
  const { t, locale } = useI18n();
  const [state, setState] = React.useState<TestMailState>({ kind: "idle" });

  const send = async (to: string) => {
    setState({ kind: "sending" });
    try {
      const out = await sendTestEmail(to);
      setState({ kind: "sent", out });
    } catch (err) {
      const body = err instanceof ApiError ? (err.raw as { category?: unknown } | null | undefined) : null;
      setState({
        kind: "failed",
        reasonCode: describeFailure(err),
        category: typeof body?.category === "string" ? body.category : null,
      });
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-5" data-testid="admin-ops-status-test-mail">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-16 font-semibold">{t("platformOps.mail.title")}</h3>
        <p className="text-12 text-muted-foreground">{t("platformOps.mail.intro")}</p>
      </div>
      <DiagnosticEmailForm action="mail" pending={state.kind === "sending"} onEdit={() => setState({ kind: "idle" })} run={send} />
      {state.kind === "sent" && (
        <p role="status" className="break-words text-12 text-card-foreground" data-testid="admin-ops-status-test-mail-sent">
          {t("platformOps.mail.sentTo")}<span className="font-medium">{state.out.sentTo}</span>{t("platformOps.mail.time", { time: formatTime(state.out.sentAt) })}
          {state.out.providerMessageId !== null && (
            <span className="text-muted-foreground">{t("platformOps.mail.receipt")}<code className="font-mono text-11">{state.out.providerMessageId}</code></span>
          )}
          {t("platformOps.mail.confirm", { subject: state.out.subject })}
        </p>
      )}
      {state.kind === "failed" && (
        <p role="alert" className="break-words text-12 text-destructive" data-testid="admin-ops-status-test-mail-failed">
          {state.reasonCode === "NOT_PLATFORM_SUPERUSER"
            ? t("platformOps.functionDenied")
            : state.reasonCode === "MAIL_NOT_CONFIGURED"
              ? t("platformOps.mail.configMissing", { detail: state.category === "configuration_invalid" ? t("platformOps.mail.configInvalid") : "" })
              : state.reasonCode === "NO_RECIPIENT"
                ? t("platformOps.mail.noRecipient")
                : t("platformOps.mail.failed", { reason: failureReason(state.reasonCode, locale), category: state.category !== null ? ` · ${state.category}` : "" })}
        </p>
      )}
    </div>
  );
}

type ThrottleState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "ready"; email: string; out: InspectPasswordResetThrottleOut; checkedAt: string }
  | { kind: "failed"; reasonCode: ReturnType<typeof describeFailure> };

/**
 * 「忘记密码限流状态」——见文件头 2026-09-04（issue #2632）一节。只读诊断，
 * 不提供任何"清除限流"的操作：那是一个需要单独裁决的能力（清冷却还是清每日
 * 上限？要不要审计记录？），本次事故只要求"能看见"，见用例头注。
 */
function PasswordResetThrottlePanel() {
  const { t, locale } = useI18n();
  const [state, setState] = React.useState<ThrottleState>({ kind: "idle" });

  const check = async (target: string) => {
    setState({ kind: "checking" });
    try {
      const out = await inspectPasswordResetThrottle(target);
      setState({ kind: "ready", email: target, out, checkedAt: new Date().toISOString() });
    } catch (err) {
      setState({ kind: "failed", reasonCode: describeFailure(err) });
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-5" data-testid="admin-ops-status-reset-throttle">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-16 font-semibold">{t("platformOps.throttle.title")}</h3>
        <p className="text-12 text-muted-foreground">{t("platformOps.throttle.intro")}</p>
      </div>
      <DiagnosticEmailForm action="throttle" pending={state.kind === "checking"} onEdit={() => setState({ kind: "idle" })} run={check} />
      {state.kind === "ready" && (
        <div role="status" className="flex flex-col gap-1 break-words text-12 text-card-foreground" data-testid="admin-ops-status-reset-throttle-result">
          <p className="text-12 text-muted-foreground">{t("platformOps.cooldownAsOf", { time: formatTime(state.checkedAt) })}</p>
          {!state.out.registered ? (
            <p data-testid="admin-ops-status-reset-throttle-unregistered">
              <span className="font-medium">{state.email}</span>{t("platformOps.throttle.unregisteredBeforeTag")}<code className="font-mono text-11">{t("platformOps.throttle.tag")}</code>{t("platformOps.throttle.unregisteredAfterTag")}
            </p>
          ) : (
            <>
              <p className="font-medium">{t("platformOps.throttle.for", { email: state.email })}</p>
              <p>
                {t("platformOps.throttle.issued")}<span className="font-medium tabular-nums">{state.out.issuedInLast24h}</span>
                {" / "}
                <span className="tabular-nums">{state.out.dailyCap}</span>{t("platformOps.throttle.times")}
                {state.out.overDailyCap && <span className="ml-1 font-medium text-destructive">{t("platformOps.throttle.cap")}</span>}
              </p>
              <p>
                {t("platformOps.throttle.last", { time: state.out.lastIssuedAt === null ? t("platformOps.throttle.never") : formatTime(state.out.lastIssuedAt) })}
                {state.out.cooling && state.out.cooldownEndsAt !== null && (
                  <span className="ml-1 font-medium text-destructive">{t("platformOps.throttle.cooldown", { seconds: state.out.cooldownSeconds, time: formatTime(state.out.cooldownEndsAt) })}</span>
                )}
              </p>
              {!state.out.overDailyCap && !state.out.cooling && (
                <p className="text-muted-foreground">{t("platformOps.throttle.clear")}</p>
              )}
            </>
          )}
        </div>
      )}
      {state.kind === "failed" && (
        <p role="alert" className="break-words text-12 text-destructive" data-testid="admin-ops-status-reset-throttle-failed">
          {state.reasonCode === "NOT_PLATFORM_SUPERUSER"
            ? t("platformOps.functionDenied")
            : t("platformOps.lookupFailed", { reason: failureReason(state.reasonCode, locale) })}
        </p>
      )}
    </div>
  );
}

type TimelineView = {
  expanded: boolean;
  filter: "all" | "issues" | "down";
  selectedTime: number | null;
};

function UptimeTimeline({ buckets, view, onChange }: {
  buckets: UptimeBucket[];
  view: TimelineView;
  onChange: (view: TimelineView) => void;
}) {
  const { t, locale } = useI18n();
  const { selectedTime, filter, expanded } = view;
  // The server shifts every bucket boundary on each read. Anchor a selection at
  // its midpoint; follow the latest interval when the selection ages out.
  const selected = selectedTime === null ? -1 : buckets.findIndex(bucket =>
    Date.parse(bucket.from) <= selectedTime && selectedTime < Date.parse(bucket.to));
  const cursor = selected === -1 ? buckets.length - 1 : selected;
  function setCursor(index: number) {
    const bucket = buckets[index];
    if (!bucket) return;
    const midpoint = (Date.parse(bucket.from) + Date.parse(bucket.to)) / 2;
    onChange({ ...view, selectedTime: index === buckets.length - 1 || !Number.isFinite(midpoint) ? null : midpoint });
  }
  const date = new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" });
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const intervals = buckets.map((bucket, index) => {
    const start = new Date(bucket.from);
    const end = new Date(bucket.to);
    const sameDay = start.toDateString() === end.toDateString();
    const range = Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())
      ? "—"
      : `${date.format(start)} ${time.format(start)}–${sameDay ? "" : date.format(end) + " "}${time.format(end)}`;
    const status = bucket.status === "no_data" ? t("platformOps.uptime.noChecks")
      : bucket.status === "up" ? t("platformOps.uptime.up", { checks: bucket.checks })
      : t("platformOps.uptime.down", { down: bucket.downChecks, checks: bucket.checks });
    return { ...bucket, index, range, label: `${range} · ${status}` };
  });
  const problems = intervals.filter(b => filter === "down" ? b.status === "down" : b.status !== "up");
  const previous = problems.filter(b => b.index < cursor).at(-1);
  const next = problems.find(b => b.index > cursor);
  const visible = filter === "all" ? intervals : problems;
  const gaps = intervals.filter((b) => b.status === "no_data").length;

  return (
    <>
      <div className="relative my-3 rounded-md focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
      <div aria-hidden="true" className="flex h-12 w-full gap-px sm:h-16 sm:gap-0.5" data-testid="admin-ops-status-uptime-bar">
        {intervals.map((b, i) => (
          <div key={b.from} title={b.label}
            data-testid={`admin-ops-status-uptime-segment-${b.status === "no_data" ? "empty" : b.status}`}
            className={`h-full min-w-0 flex-1 rounded-sm ${cursor === i ? "ring-2 ring-primary ring-offset-1" : ""} ${b.status === "up" ? "bg-success" : b.status === "down" ? "bg-destructive" : "bg-muted"}`}
          />
        ))}
      </div>
      {intervals.length > 0 && <input type="range" min={0} max={intervals.length - 1} step={1}
        value={cursor} onChange={event => setCursor(event.currentTarget.valueAsNumber)}
        aria-label={t("platformOps.timeline")} aria-valuetext={intervals[cursor]?.label}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />}
      </div>
      {intervals.length > 0 && <>
        <div className="flex justify-between gap-2 text-11 tabular-nums text-muted-foreground" aria-hidden>
          <span>{intervals[0]?.range}</span><span className="text-right">{intervals.at(-1)?.range}</span>
        </div>
        <p className="my-2 rounded-control bg-panel px-3 py-2 text-13 font-medium tabular-nums" data-testid="uptime-selection" aria-live="polite">
          {intervals[cursor]?.label}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={!previous} onClick={() => previous && setCursor(previous.index)}>{t("platformOps.previousIssue")}</Button>
          <Button variant="outline" size="sm" disabled={!next} onClick={() => next && setCursor(next.index)}>{t("platformOps.nextIssue")}</Button>
          <Button variant="ghost" size="sm" disabled={cursor === intervals.length - 1} onClick={() => setCursor(intervals.length - 1)}>{t("platformOps.latest")}</Button>
          <span className="text-12 text-muted-foreground">{t("platformOps.timeZone", { zone: time.resolvedOptions().timeZone })}</span>
        </div>
      </>}
      {gaps > 0 && <p className="text-12 text-muted-foreground">{t("platformOps.uptime.gaps", { count: gaps })}</p>}
      <details open={expanded} className="mt-2 border-t border-border pt-3 text-13">
        <summary className="cursor-pointer py-1 font-medium"
          onClick={event => { event.preventDefault(); onChange({ ...view, expanded: !expanded }); }}>
          {t("platformOps.uptime.details")}
        </summary>
        <div className="my-2 flex flex-wrap gap-3">
          <Checkbox checked={filter !== "all"} onChange={event => onChange({ ...view, filter: event.target.checked ? "issues" : "all" })}
            label={t("platformOps.uptime.problems")} />
          <Checkbox checked={filter === "down"} onChange={event => onChange({ ...view, filter: event.target.checked ? "down" : "issues" })}
            label={t("platformOps.downOnly")} />
        </div>
        {visible.length === 0 ? <p role="status">{t(filter === "down" ? "platformOps.noDown" : "platformOps.uptime.allClear")}</p> : (
          <ol tabIndex={0} aria-label={t("platformOps.uptime.details")} className="max-h-64 divide-y divide-border overflow-y-auto tabular-nums">
            {visible.map(b => <li key={b.from}>
              <button type="button" aria-pressed={cursor === b.index} onClick={() => setCursor(b.index)}
                className="w-full rounded-control p-2 text-left transition-colors duration-fast hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-accent aria-pressed:font-semibold">
                <span className={b.status === "down" ? "text-destructive" : undefined}>{b.label}</span>
              </button>
            </li>)}
          </ol>
        )}
      </details>
    </>
  );
}

function ServiceUptimePanel() {
  const { t, locale } = useI18n();
  const { state, reload } = useOperatorPanel(getServiceUptimeStatus, describeFailure);
  const [timeline, setTimeline] = React.useState<TimelineView>({ expanded: false, filter: "issues", selectedTime: null });

  const downBuckets = state.kind === "ready" && Array.isArray(state.out.buckets) ? state.out.buckets.filter((b) => b.status === "down").length : 0;

  return (
    <div className="flex min-w-0 flex-col gap-5" data-testid="admin-ops-status-uptime">
      {state.kind === "ready" && state.out.configured && state.out.totalChecks > 0 && (
        <div className="grid min-w-0 grid-cols-2 gap-3 xl:grid-cols-4">
          {([
            [Activity, t("platformOps.uptime.availability"), state.out.availabilityPercent === null ? t("platformOps.uptime.unavailable") : state.out.availabilityPercent.toFixed(2) + "%", "bg-accent text-brand-ink"],
            [ChartColumn, t("platformOps.samples"), state.out.totalChecks.toLocaleString(locale), "bg-ai-tint text-ai-tint-foreground"],
            [CircleOff, t("platformOps.outages"), downBuckets.toLocaleString(locale), "bg-warning-tint text-warning-tint-foreground"],
            [Clock, t("platformOps.noData"), state.out.buckets.filter(b => b.status === "no_data").length.toLocaleString(locale), "bg-muted text-muted-foreground"],
          ] as const).map(([Icon, label, value, color]) => <div key={label} className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-3 sm:p-5">
            <div className="flex items-center gap-2 text-13 font-medium"><Icon aria-hidden className={`h-8 w-8 shrink-0 rounded-lg p-2 ${color}`}/>{label}</div>
            <strong className="block break-words text-24 tabular-nums">{value}</strong>
          </div>)}
        </div>
      )}
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-col gap-0.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-16 font-semibold">{state.kind === "ready" ? t("platformOps.window", { hours: state.out.windowHours }) : t("platformOps.uptime.title")}</h3>
          <Button variant="outline" size="sm" disabled={state.kind === "loading"} onClick={reload}>
            {t("platformOps.uptime.refresh")}
          </Button>
        </div>
        <p className="text-12 text-muted-foreground">
          {t("platformOps.uptime.intro", { hours: state.kind === "ready" ? state.out.windowHours : 24, minutes: state.kind === "ready" ? state.out.bucketMinutes : 15 })}
        </p>
        {state.kind === "ready" && state.out.target !== null && (
          <p className="break-all text-12 text-muted-foreground" data-testid="admin-ops-status-uptime-target">
            {t("platformOps.uptime.target")}<code className="font-mono text-11">{state.out.target}</code>
          </p>
        )}
      </div>
      {state.kind === "loading" && (
        <p role="status" className="flex items-center gap-1.5 text-12 text-muted-foreground" data-testid="admin-ops-status-uptime-loading">
          <Loader2 aria-hidden className="h-3 w-3 animate-spin" />{t("platformOps.loading")}</p>
      )}
      {state.kind === "failed" && (
        <p role="alert" className="break-words text-12 text-destructive" data-testid="admin-ops-status-uptime-failed">
          {state.cause === "NOT_PLATFORM_SUPERUSER"
            ? t("platformOps.functionDenied")
            : t("platformOps.lookupFailed", { reason: failureReason(state.cause, locale) })}
        </p>
      )}
      {state.kind === "ready" && !state.out.configured && (
        <p className="text-12 text-muted-foreground" data-testid="admin-ops-status-uptime-unconfigured">
          {t("platformOps.uptime.unconfiguredBeforeTarget")}<code className="font-mono text-11">DEV_APP_UPTIME_URL</code>{t("platformOps.uptime.unconfiguredBetweenTargets")}<code className="font-mono text-11">APP_PUBLIC_URL</code>{t("platformOps.uptime.unconfiguredAfterTargets")}
        </p>
      )}
      {state.kind === "ready" && state.out.configured && state.out.totalChecks === 0 && (
        <p className="text-12 text-muted-foreground" data-testid="admin-ops-status-uptime-no-data">
          {t("platformOps.uptime.noData", { hours: state.out.windowHours })}
        </p>
      )}
      {state.kind === "ready" && state.out.configured && state.out.totalChecks > 0 && (
        <div className="flex flex-col gap-1.5">
          <UptimeTimeline buckets={state.out.buckets} view={timeline} onChange={setTimeline} />
          <p role="status" className="text-12 text-card-foreground" data-testid="admin-ops-status-uptime-percent">
            {t("platformOps.uptime.availability")}<span className="font-medium tabular-nums">{state.out.availabilityPercent === null ? t("platformOps.uptime.unavailable") : `${state.out.availabilityPercent.toFixed(2)}%`}</span>
            <span className="ml-1 text-muted-foreground">
              {t("platformOps.uptime.summary", { hours: state.out.windowHours, checks: state.out.totalChecks, up: state.out.upChecks, interruptions: downBuckets > 0 ? t("platformOps.uptime.interruptions", { count: downBuckets }) : "" })}
            </span>
          </p>
        </div>
      )}
      </div>
    </div>
  );
}

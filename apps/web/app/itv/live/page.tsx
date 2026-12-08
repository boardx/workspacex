"use client";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";

/**
 * #356 —— `/itv/live`：访谈列表的第一条真正端到端路径，接的是
 * `interview-scope.controller.ts` 真实暴露的两条读路由（`GET /interviews`、
 * `GET /interviews/:interviewId`）。
 *
 * ## 为什么是新路由，不是把 `/itv` 接上真数据
 *
 * `apps/web/app/itv/page.tsx` 是 UI 先行原型 v2：`lib/mock/itv.ts` 近 900 行，
 * 覆盖模板库/向导/研究设计/质性现场/虚拟专家/证据矩阵/洞察报告——这些展示字段
 * （`InterviewRowView.progress/metric/templateName/actions`、`VirtualExpert`、
 * `MatrixRow`……）在契约 `interview.ts` 里确实存在对应的 operations（wizard、
 * outline、research-plan、rq-coverage……），但 `apps/api/src/interface/controllers/`
 * 下**只有 `interview-scope.controller.ts` 一个文件**，只实现了 `listInterviews` /
 * `getInterview` / `attachToProjectStep` / `detachFromProjectStep` 四条。
 * 硬接 `/itv` 意味着要么把绝大多数展示字段的取数来源现编出来（`design-coherence.md`
 * 点名过的事故：编一个看起来算过的数），要么把整屏拆得七零八落。两者都不是这次
 * 该交付的东西——与 F122 开 `/project/live` 而不是碰 `/projects` 的理由完全同型。
 *
 * `/itv` 保持不动；这里新开一条干净路由，只做「登录 → 选范围 → 刷新列表 → 点开一条
 * 看详情」，证明这条链路在真实 HTTP + 真实 Postgres 上成立。
 *
 * ## 已知缺口（#356 调查结论，不在这里假装解决）
 *
 * 模板库 / 套用模板新建访谈 / 研究设计 / 质性现场记录 / 虚拟专家推演 / 证据矩阵 /
 * 洞察报告——`lib/mock/itv.ts` 里这些板块背后，此刻没有一个真实 controller 可挂。
 * F86（consent-token 持久化）已经换成真实 Postgres（本 issue 的另一半），但签署
 * 令牌/门户令牌/授权页三条 use case 同样没有 controller，无法从前端触发。
 */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError, clearStoredSessionToken, getStoredSessionToken, storeSessionToken } from "@/lib/api-client";
import { getInterview, listInterviews, login, type GetInterviewOut, type InterviewRow } from "@/lib/live-interviews";

const statusKeys: Record<string, MessageKey> = {"draft": "itv.status.draft", "proposed": "itv.live.status.proposed", "confirmed": "itv.live.status.confirmed", "completed": "itv.status.completed", "failed": "itv.status.failed", "running": "itv.status.running"};

function InterviewItem({
  item,
  onOpen,
}: {
  item: InterviewRow;
  onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <li
      data-testid={`live-itv-item-${item.interviewId}`}
      className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-13"
    >
      <button
        type="button"
        data-testid={`live-itv-open-${item.interviewId}`}
        className="text-left font-medium underline-offset-2 transition-colors hover:underline"
        onClick={() => onOpen(item.interviewId)}
      >
        {item.title}
      </button>
      <span className="flex items-center gap-2 text-12 text-muted-foreground">
        <span data-testid={`live-itv-source-${item.interviewId}`}>
          {item.sourceKind === "human" ? t("itv.live.human") : t("itv.live.virtual")}
        </span>
        {item.archived ? (
          <span data-testid={`live-itv-archived-${item.interviewId}`} className="rounded bg-muted px-1.5 py-0.5">
            {t("itv.live.archived")}
          </span>
        ) : null}
      </span>
    </li>
  );
}

export default function ItvLivePage() {
  const { t, locale } = useI18n();
  const [sessionToken, setSessionToken] = React.useState<string | null>(null);
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loginError, setLoginError] = React.useState<string | null>(null);
  const [loginBusy, setLoginBusy] = React.useState(false);

  const [scopeKind, setScopeKind] = React.useState<"project" | "research" | "none">("none");
  const [projectId, setProjectId] = React.useState("");
  const [researchProjectId, setResearchProjectId] = React.useState("");

  const [items, setItems] = React.useState<InterviewRow[] | null>(null);
  const [counts, setCounts] = React.useState<{ human: number; virtual: number } | null>(null);
  const [listError, setListError] = React.useState<string | null>(null);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const listRequest = React.useRef(0);
  const [listBusy, setListBusy] = React.useState(false);

  const [detail, setDetail] = React.useState<GetInterviewOut | null>(null);
  const detailRequest = React.useRef(0);
  const [detailError, setDetailError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setSessionToken(getStoredSessionToken());
  }, []);

  function clearScope() {
    ++listRequest.current;
    setListBusy(false);
    setItems(null);
    setCounts(null);
    setNextCursor(null);
    setListError(null);
    setDetail(null);
    setDetailError(null);
  }

  const refresh = React.useCallback(async (cursor?: string) => {
    const request = ++listRequest.current;
    setListBusy(true);
    setListError(null);
    setDetail(null);
    setDetailError(null);
    try {
      const out = await listInterviews({
        cursor,
        scope: {
          kind: scopeKind,
          projectId: scopeKind === "project" && projectId !== "" ? projectId : null,
          researchProjectId: scopeKind === "research" && researchProjectId !== "" ? researchProjectId : null,
        },
      });
      if (request !== listRequest.current) return;
      setItems(current => {
        const merged = new Map((cursor ? current ?? [] : []).map(item => [item.interviewId, item]));
        for (const item of out.items) merged.set(item.interviewId, item);
        return [...merged.values()];
      });
      setNextCursor(out.nextCursor && out.nextCursor !== cursor ? out.nextCursor : null);
      setCounts({ ...out.counts });
    } catch (e) {
      if (request !== listRequest.current) return;
      setListError(describeError(e));
      if (!cursor) { setItems(null); setCounts(null); setNextCursor(null); }
    } finally {
      if (request === listRequest.current) setListBusy(false);
    }
  }, [scopeKind, projectId, researchProjectId]);

  async function handleOpen(interviewId: string) {
    const request = ++detailRequest.current;
    const scopeRequest = listRequest.current;
    setDetailError(null);
    setDetail(null);
    try {
      const out = await getInterview(interviewId);
      if (scopeRequest === listRequest.current && request === detailRequest.current) setDetail(out);
    } catch (e) {
      if (scopeRequest === listRequest.current && request === detailRequest.current) setDetailError(describeError(e));
    }
  }

  async function handleLogin(ev: React.FormEvent) {
    ev.preventDefault();
    setLoginBusy(true);
    setLoginError(null);
    try {
      const out = await login(email, password);
      await storeSessionToken(out.sessionToken);
      setPassword("");
      setSessionToken(out.sessionToken);
    } catch (e) {
      setLoginError(describeError(e));
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    clearScope();
    await clearStoredSessionToken();
    setSessionToken(null);
    setItems(null);
    setCounts(null);
    setDetail(null);
  }

  return (
    <div data-testid="itv-live-page" className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
      <h1 className="text-16 font-semibold">{t("itv.live.title")}</h1>

      {sessionToken === null ? (
        <Card data-testid="live-itv-login-card">
          <CardHeader>
            <CardTitle>{t("itv.live.signIn")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-2" onSubmit={handleLogin}>
              <Input
                data-testid="live-itv-login-email" type="email" autoComplete="username" required
                aria-label={t("itv.live.email")}
                placeholder={t("itv.live.email")}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <Input
                data-testid="live-itv-login-password" autoComplete="current-password" required
                aria-label={t("itv.live.password")}
                placeholder={t("itv.live.password")}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Button variant="primary" data-testid="live-itv-login-submit" type="submit" disabled={loginBusy}>
                {loginBusy ? t("itv.live.signingIn") : t("itv.live.signIn")}
              </Button>
              {loginError !== null ? (
                <p data-testid="live-itv-login-error" className="text-12 text-destructive">
                  {loginError === "UNKNOWN_ERROR" ? t("itv.live.unknownError") : loginError}
                </p>
              ) : null}
            </form>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              data-testid="live-itv-scope-kind"
              aria-label={t("itv.live.scope")}
              options={[
                { value: "none", label: t("itv.live.noneScope") },
                { value: "project", label: t("itv.live.project") },
                { value: "research", label: t("itv.live.researchProject") },
              ]}
              value={scopeKind}
              onValueChange={(v) => { if (v !== scopeKind) clearScope(); setScopeKind(v as typeof scopeKind); }}
            />
            {scopeKind === "project" ? (
              <Input
                data-testid="live-itv-project-id"
                placeholder={t("itv.live.projectId")}
                value={projectId}
                onChange={(e) => { clearScope(); setProjectId(e.target.value); }}
                className="max-w-xs"
              />
            ) : null}
            {scopeKind === "research" ? (
              <Input
                data-testid="live-itv-research-id"
                placeholder={t("itv.live.researchId")}
                value={researchProjectId}
                onChange={(e) => { clearScope(); setResearchProjectId(e.target.value); }}
                className="max-w-xs"
              />
            ) : null}
            <Button data-testid="live-itv-refresh" onClick={() => void refresh()} disabled={listBusy}>
              {listBusy ? t("itv.live.loading") : t("itv.live.refresh")}
            </Button>
            <Button data-testid="live-itv-logout" variant="ghost" onClick={handleLogout}>
              {t("itv.live.signOut")}
            </Button>
          </div>

          {nextCursor && <Button data-testid="live-itv-more" variant="outline" disabled={listBusy} onClick={() => void refresh(nextCursor)}>{t("itv.live.more")}</Button>}
          {listError !== null ? (
            <p data-testid="live-itv-list-error" className="text-12 text-destructive">
              {listError === "UNKNOWN_ERROR" ? t("itv.live.unknownError") : listError}
            </p>
          ) : null}

          {counts !== null ? (
            <p data-testid="live-itv-counts" className="text-12 text-muted-foreground">
              {t("itv.live.counts", { human: counts.human, virtual: counts.virtual })}
            </p>
          ) : null}

          {items !== null ? (
            items.length === 0 ? (
              <p data-testid="live-itv-empty-state" className="text-12 text-muted-foreground">
                {t("itv.live.empty")}
              </p>
            ) : (
              <ul data-testid="live-itv-list" className="flex flex-col gap-1">
                {items.map((it) => (
                  <InterviewItem key={it.interviewId} item={it} onOpen={handleOpen} />
                ))}
              </ul>
            )
          ) : (
            <p data-testid="live-itv-list-empty-state" className="text-12 text-muted-foreground">
              {t("itv.live.notLoaded")}
            </p>
          )}

          {detailError !== null ? (
            <p data-testid="live-itv-detail-error" className="text-12 text-destructive">
              {detailError === "UNKNOWN_ERROR" ? t("itv.live.unknownError") : detailError}
            </p>
          ) : null}

          {detail !== null ? (
            <Card data-testid="live-itv-detail-card">
              <CardHeader>
                <CardTitle>{detail.title}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1 text-13">
                <span data-testid="live-itv-detail-source">
                  {t("itv.live.source", { kind: detail.sourceKind === "human" ? t("itv.live.human") : t("itv.live.virtual") })}
                </span>
                <span data-testid="live-itv-detail-outline-status">
                  {t("itv.live.outlineStatus", { status: detail.outlineStatus ? statusKeys[detail.outlineStatus] ? t(statusKeys[detail.outlineStatus]!) : detail.outlineStatus : t("itv.live.noOutline") })}
                </span>
                <span data-testid="live-itv-detail-started-at">
                  {detail.startedAt && Number.isFinite(Date.parse(detail.startedAt)) ? <time dateTime={detail.startedAt}>
                    {t("itv.live.startedAt", { time: new Date(detail.startedAt).toLocaleString(locale) })}
                  </time> : t("itv.live.startedAt", { time: detail.startedAt || t("itv.live.notStarted") })}
                </span>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}

function describeError(e: unknown): string {
  if (e instanceof ApiError) return e.reasonCode ?? `HTTP ${e.status}`;
  if (e instanceof Error) return e.message;
  return "UNKNOWN_ERROR";
}

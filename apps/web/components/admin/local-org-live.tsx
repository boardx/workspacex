"use client";
import * as React from "react";
import { ServerCog, User, CloudOff } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useOptionalSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import { httpFailureText } from "@/lib/http-failure-text";
import { localOrgGuaranteeKey, localOrgStartupHint } from "@/lib/i18n/namespaces/local-org";
import { useUsageRead } from "./ai-usage-read";
import { matchesPeople } from "@/components/org-admin/people-controls";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { listCapabilities } from "@/lib/live-capabilities";
import { getLocalOrg, getLocalRuntimeStatus } from "@/lib/live-identity";
import { LOCAL_ORG_GUARANTEES, LOCAL_RUNTIME_STARTUP_HINT, isLocalModelEndpoint, localOrgCloudDisabledReason } from "@/lib/identity";

/**
 * #1172 —— 「我的本地」屏的三块数据接 **F16 / F15 的既有真端点**。
 *
 * ## 本组件不新增任何后端
 *
 * `GET /identity/local-org`（F16）、`GET /capabilities`（F15）、
 * `GET /identity/local-org/runtime`（F16）三条都已实现并 passing，只是前端一直读
 * `identity.mock.ts` 与组件里写死的 `DEMO_MODELS`。所以这是纯接线。
 *
 * ## orgId 从 `getLocalOrg()` 拿，不从会话拿
 *
 * 会话的 `currentOrgId` 是**当前正在用的**组织，可能是任意一个正式组织；
 * 拿它去查本地运行时会问错组织。本地组织的 id 只有 `getLocalOrg()` 知道——
 * 而它无参数（契约刻意如此：接受 org id 的端点就是可以被指向别人本地组织的端点）。
 *
 * ## 云端与否仍然只有一处判定
 *
 * `isLocalModelEndpoint(endpoint)`。契约里 `CapabilityListing` **故意没有**
 * `endpointKind: "cloud" | "self-hosted"` 这种标签字段，理由逐字写在契约注释里：
 * 一条写着 self-hosted 却指向 api.example.com 的记录会让承诺静默失效而无人发现。
 * 端点是事实，云端与否是推导——所以这里不读任何分类字段，也不自己认「什么是云端」。
 */

const getModels = (id: string) => listCapabilities(id, "model");
const readLocalOrg = () => getLocalOrg();

export function LocalOrgLive({ children }: { children?: React.ReactNode }) {
  const { locale, t } = useI18n();
  // 所有者就是当前登录的人（本地组织恒为单人）。名字读会话里已解析的 identity，
  // 不用 `mockIdentity()`——那是这一屏最后一处 mock 读点。
  const session = useOptionalSession();
  const ownerDisplayName = session?.identity?.displayName ?? t("localOrg.self");
  const { data: org, error, refresh } = useUsageRead(session?.session?.userId ?? "current", readLocalOrg);
  const [query, setQuery] = React.useState("");
  const [localOnly, setLocalOnly] = React.useState(false);
  const models = useUsageRead(org?.org.id ?? null, getModels);
  const runtime = useUsageRead(org?.org.id ?? null, getLocalRuntimeStatus);
  const matches = matchesPeople(query);
  const filtered = models.data?.filter(m => matches(m.name, m.id, m.endpoint ?? "") &&
    (!localOnly || (m.enabled && m.endpoint !== null && isLocalModelEndpoint(m.endpoint))));
  if (!org) {
    const failure = error?.cause;
    const missing = failure instanceof ApiError && failure.status === 404;
    return (
      <Card className="order-1 lg:col-start-1 lg:row-span-2">
        <CardContent className="flex flex-wrap items-center gap-3 p-4 text-13">
          {!error ? <p role="status">{t("localOrg.loading")}</p> : missing ? (
            <p role="status" data-testid="local-org-missing">{t("localOrg.missing")}</p>
          ) : (
            <>
              <p role="alert" data-testid="local-org-load-failed">
                {failure instanceof ApiError ? t("localOrg.loadFailed", { error: httpFailureText(failure.status, locale) }) : t("orgPeople.localFailure")}
              </p>
              <Button size="sm" variant="outline" onClick={refresh}>{t("adminCommon.retry")}</Button>
            </>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      {/* ── 成员：只有自己，且没有邀请入口 ── */}
      <section className="order-2 flex min-w-0 flex-col gap-2 lg:col-start-2 lg:row-start-1" data-testid="local-org-members">
        <div className="flex items-center gap-1.5">
          <User aria-hidden className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-14 font-semibold">{t("localOrg.members")}</h2>
          <span className="text-11 text-muted-foreground" data-testid="local-org-member-count">
            {t("localOrg.memberCount", { count: org.memberCount })}
          </span>
        </div>
        <Card>
          <CardContent className="flex flex-col gap-2 pt-3">
            <div className="flex items-center gap-2">
              <span className="text-13 font-medium">{ownerDisplayName}</span>
              <Badge tone="outline">{t("localOrg.owner")}</Badge>
            </div>
            {/* 没有「邀请成员」按钮，而且这里说清楚为什么——空着会读作「功能还没做」 */}
            <p className="text-12 text-muted-foreground" data-testid="local-org-no-invite">
              {t("localOrg.noInvite")}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* ── 模型：云端整行禁用并注明原因，不是隐藏 ── */}
      <section className="order-3 flex min-w-0 flex-col gap-2 lg:col-start-1 lg:row-start-2" data-testid="local-org-models">
        <div className="flex items-center gap-1.5">
          <ServerCog aria-hidden className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-14 font-semibold">{t("localOrg.models")}</h2>
          <span className="text-11 text-muted-foreground">{t("localOrg.endpointRule")}</span>
        </div>
        <Card>
          <CardContent className="flex flex-col pt-2">
            {!models.data && !models.error && <p role="status" className="py-2 text-12 text-muted-foreground">{t("localOrg.loading")}</p>}
            {models.error && <div role="alert" className="flex flex-wrap items-center gap-2 py-2 text-12">
              {t("orgPeople.modelsFailed")}
              <Button variant="outline" size="sm" onClick={models.refresh}>{t("adminCommon.retry")}</Button>
            </div>}
            {!!models.data?.length && <div className="flex flex-wrap items-center gap-3 border-b border-border py-3">
              <Input type="search" className="min-w-0 flex-1 basis-48" aria-label={t("orgPeople.modelSearch")}
                placeholder={t("orgPeople.modelSearch")} value={query} onChange={e=>setQuery(e.currentTarget.value)} />
              <label className="flex items-center gap-2 text-13">
                <input type="checkbox" checked={localOnly} onChange={e=>setLocalOnly(e.currentTarget.checked)} />
                {t("orgPeople.onDeviceOnly")}
              </label>
            </div>}
            {!!models.data?.length && !filtered?.length && <p role="status" className="py-5 text-center text-13">{t("orgControlsRedesign.noMatches")}</p>}
            {models.data?.length === 0 && (
              // ⚠ F15 V1：组织没配模型就是空的。产品代码里不存在内置默认清单，
              //   `lint-no-builtin-capabilities` 把 `lib/mock/` 之外的清单形状当违规。
              <p className="py-2 text-12 text-muted-foreground" data-testid="local-org-models-empty">
                {t("localOrg.modelsEmpty")}
              </p>
            )}
            {filtered?.map((m) => {
              // 判定用契约的函数，界面不自己认「什么是云端」；endpoint 为 null 的能力不是模型，按非本机处理
              const local = m.endpoint !== null && isLocalModelEndpoint(m.endpoint);
              return (
                <div
                  key={m.id}
                  data-testid={`local-org-model-${m.id}`}
                  data-disabled={local && m.enabled ? undefined : "true"}
                  className="flex flex-wrap items-center gap-2 border-b border-border-subtle py-2.5 last:border-0"
                >
                  <span className={local && m.enabled ? "break-all text-13 font-medium" : "break-all text-13 font-medium text-disabled-foreground"}>
                    {m.name}
                  </span>
                  <code className="break-all text-11 text-muted-foreground">{m.endpoint ?? "—"}</code>
                  {local ? (
                    <>
                      <Badge tone="outline">{t("localOrg.onDevice")}</Badge>
                      {!m.enabled && <Badge tone="neutral">{t("orgPeople.bindingDisabled")}</Badge>}
                    </>
                  ) : (
                    <>
                      <Badge tone="outline">
                        <CloudOff aria-hidden className="mr-1 h-3 w-3" />
                        {t("localOrg.disabled")}
                      </Badge>
                      {/* 原因就摆在行上——「禁用但不说为什么」和隐藏一样让人误解 */}
                      <p className="w-full text-11 text-muted-foreground" data-testid={`local-org-model-reason-${m.id}`}>
                        {m.endpoint === null
                          ? t("localOrg.noEndpoint")
                          : locale === "zh-CN"
                            ? localOrgCloudDisabledReason(m.endpoint)
                            : t("localOrg.cloudDisabledReason", {
                                endpoint: m.endpoint,
                                guarantee: t(localOrgGuaranteeKey(LOCAL_ORG_GUARANTEES[0].id)),
                              })}
                      </p>
                    </>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </section>

      {/* ── 本地运行时 ── */}
      <section className="order-1 flex min-w-0 flex-col gap-2 lg:col-start-1 lg:row-start-1" data-testid="local-org-runtime">
        <div className="flex items-center gap-1.5">
          <ServerCog aria-hidden className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-14 font-semibold">{t("localOrg.runtime")}</h2>
        </div>
        <Card>
          <CardContent className="flex flex-col gap-1.5 pt-3">
            {runtime.data ? (
              <>
                <div className="flex items-center gap-2">
                  <Badge tone="outline">{runtime.data.available ? t("localOrg.ready") : t("localOrg.notReady")}</Badge>
                  <code className="break-all text-11 text-muted-foreground">{runtime.data.endpoint}</code>
                </div>
                {!runtime.data.available && (
                  // ⚠ 启动指引，不是「稍后重试」，也没有任何切换到云端的入口。
                  //   文案取契约常量：服务端在 200 body 里也带一份 startupHint，
                  //   已知契约指引只做显示翻译；未知服务端指引保持原样，不改写。
                  <p className="text-12 text-muted-foreground" data-testid="local-org-runtime-hint">
                    {localOrgStartupHint(t, runtime.data.failure?.startupHint ?? LOCAL_RUNTIME_STARTUP_HINT)}
                  </p>
                )}
              </>
            ) : runtime.error ? (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-12">
                {t("orgPeople.runtimeFailed")}
                <Button size="sm" variant="outline" onClick={runtime.refresh}>{t("adminCommon.retry")}</Button>
              </div>
            ) : (
              <p className="text-12 text-muted-foreground">{t("localOrg.loading")}</p>
            )}
          </CardContent>
        </Card>
      </section>
      {children}
    </>
  );
}

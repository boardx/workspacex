"use client";

import { useEffect, useState, type FormEvent } from "react";
import { workSkillMeta } from "@repo/contracts";
import { Plug } from "lucide-react";
import { AdminNav } from "@/components/admin/admin-nav";
import { AppShell } from "@/components/shell/app-shell";
import { useSession } from "@/components/session/session-provider";
import { useAuthenticatedSessionScope } from "@/lib/authenticated-session-scope";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import { listMcpServers, type ListMcpServersOut } from "@/lib/live-mcp-admin";
import {
  deleteOrgToolCapabilityGrant,
  getWorkSkillReadiness,
  listOrgToolCapabilityGrants,
  upsertOrgToolCapabilityGrant,
  type OrgToolCapabilityGrantItem,
  type OrgToolCapabilityGrantState,
  type WorkSkillReadiness,
} from "@/lib/live-work-skill";
import { OrganizationContent, OrganizationPageHeader, OrganizationSection } from "./organization-content";
import { StandingToolGrantsSection } from "./standing-tool-grants";

type ToolStatus = WorkSkillReadiness["items"][number]["reasonCode"];

type ReadinessKind = "ready" | "noEnabledTool" | "denied" | "unregistered" | "unavailable";

const READINESS_META: Record<
  ToolStatus | "error",
  { kind: ReadinessKind; tone: "success" | "warning" | "danger" | "outline" | "neutral" }
> = {
  OK: { kind: "ready", tone: "success" },
  NO_ENABLED_TOOL: { kind: "noEnabledTool", tone: "warning" },
  GRANT_DENIED: { kind: "denied", tone: "danger" },
  CATEGORY_UNREGISTERED: { kind: "unregistered", tone: "outline" },
  GRANT_LOOKUP_FAILED: { kind: "unavailable", tone: "neutral" },
  error: { kind: "unavailable", tone: "neutral" },
};

function apiErrorCode(cause: unknown): string | null {
  if (!(cause instanceof ApiError)) return null;
  if (typeof cause.raw === "object" && cause.raw !== null && "code" in cause.raw) {
    const code = (cause.raw as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return cause.reasonCode;
}

export function OrganizationToolsScreen({ category, skillId }: { category?: string; skillId?: string }) {
  const { session } = useSession();
  const scope = useAuthenticatedSessionScope();
  if (!session) return null;
  return <OrganizationTools key={JSON.stringify([scope, session.currentOrgId, session.userId, category, skillId])} category={category} skillId={skillId} />;
}

function OrganizationTools({ category, skillId }: { category?: string; skillId?: string }) {
  const { t, locale } = useI18n();
  const isZh = locale === "zh-CN";
  const [attempt, setAttempt] = useState(0);
  const [servers, setServers] = useState<ListMcpServersOut | "error" | null>(null);
  const [status, setStatus] = useState<ToolStatus | "error" | null>(null);
  const [grants, setGrants] = useState<readonly OrgToolCapabilityGrantItem[] | "denied" | "error" | null>(null);
  const [grantCategory, setGrantCategory] = useState(category ?? "");
  const [toolRef, setToolRef] = useState("");
  const [grantState, setGrantState] = useState<OrgToolCapabilityGrantState>("granted");
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [bindingRevision, setBindingRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [feedback, setFeedback] = useState<"saved" | "missing" | "invalid" | "denied" | "unregistered" | "failed" | null>(null);
  const feedbackText = {
    saved: t("state.saved"),
    missing: isZh ? "请填写能力分类和工具标识。" : "Capability category and tool reference are required.",
    invalid: isZh ? "请填写合法的能力分类（如 knowledge.search）与工具标识。" : "Provide a valid capability category and tool reference.",
    denied: isZh ? "需要组织管理员权限才能修改工具能力绑定。" : "Organization admin permission is required.",
    unregistered: t("orgTools.unregistered"),
    failed: t("orgTools.unavailable"),
  };
  const bindings = typeof grants === "string" ? null : grants;
  const search = query.trim().toLowerCase();
  const matches = bindings?.filter(({ category, toolRef }) =>
    category.toLowerCase().includes(search) || toolRef.toLowerCase().includes(search),
  );
  const existing = bindings?.find((item) => item.category === grantCategory.trim() && item.toolRef === toolRef.trim());
  const unchanged = existing?.enabled === enabled && existing.grantState === grantState;

  useEffect(() => {
    let current = true;
    setServers(null);
    void listMcpServers().then(
      (rows) => { if (current) setServers(rows); },
      () => { if (current) setServers("error"); },
    );
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => {
    if (!category || !skillId) return;
    let current = true;
    setStatus(null);
    void getWorkSkillReadiness(skillId).then(
      (result) => {
        if (!current) return;
        const match = result.items.find((item) => item.category === category);
        setStatus(match && Object.hasOwn(READINESS_META, match.reasonCode) ? match.reasonCode : "error");
      },
      () => { if (current) setStatus("error"); },
    );
    return () => { current = false; };
  }, [attempt, bindingRevision, category, skillId]);

  useEffect(() => {
    let current = true;
    setGrants(null);
    void Promise.resolve()
      .then(() => listOrgToolCapabilityGrants())
      .then(
        (result) => { if (current) setGrants(result.items); },
        (cause) => {
          if (!current) return;
          setGrants(cause instanceof ApiError && cause.status === 403 ? "denied" : "error");
        },
      );
    return () => { current = false; };
  }, [attempt, bindingRevision]);

  const statusMessage: Record<ToolStatus | "error", string> = {
    OK: t("orgTools.ready"),
    NO_ENABLED_TOOL: t("orgTools.noEnabledTool"),
    CATEGORY_UNREGISTERED: t("orgTools.unregistered"),
    GRANT_DENIED: t("orgTools.denied"),
    GRANT_LOOKUP_FAILED: t("orgTools.unavailable"),
    error: t("orgTools.unavailable"),
  };

  const readinessKindLabel: Record<ReadinessKind, string> = {
    ready: isZh ? "已就绪" : "Ready",
    noEnabledTool: isZh ? "未配置启用工具" : "No enabled tool",
    denied: isZh ? "已拒绝" : "Denied",
    unregistered: isZh ? "未注册分类" : "Unregistered",
    unavailable: isZh ? "暂不可用" : "Unavailable",
  };

  const applyGrantMutation = async (fn: () => Promise<unknown>) => {
    if (busy || !bindings) return;
    setBusy(true);
    setFeedback(null);
    try {
      await fn();
      // Use the same cancellable reads as manual refresh so earlier responses cannot overwrite a write.
      setGrants(null);
      setStatus(null);
      setFeedback("saved");
      setBindingRevision((value) => value + 1);
    } catch (cause) {
      if (apiErrorCode(cause) === "WORK_SKILL_CAPABILITY_UNREGISTERED") setFeedback("unregistered");
      else if (cause instanceof ApiError && cause.status === 403) {
        setFeedback("denied");
        setGrants("denied");
      } else if (cause instanceof ApiError && cause.status === 422) setFeedback("invalid");
      else setFeedback("failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitGrant = (event: FormEvent) => {
    event.preventDefault();
    const targetCategory = grantCategory.trim();
    const targetTool = toolRef.trim();
    if (unchanged) return;
    if (!targetCategory || !targetTool) {
      setFeedback("missing");
      return;
    }
    const input = workSkillMeta.UpsertOrgToolCapabilityGrant.safeParse({
      category: targetCategory, toolRef: targetTool, enabled, grantState,
    });
    if (!input.success) {
      setFeedback("invalid");
      return;
    }
    void applyGrantMutation(() => upsertOrgToolCapabilityGrant(input.data));
  };

  const readinessMeta = status ? READINESS_META[status] : null;

  return (
    <AppShell previewRole={null} left={<AdminNav active="org-tools" />}>
      <OrganizationContent testId="organization-tools">
        <OrganizationPageHeader
          title={t("adminNavigation.item.org-tools")}
          icon={Plug}
          actions={<Button variant="outline" disabled={busy || revoking} onClick={() => { setFeedback(null); setAttempt((value) => value + 1); }}>{t("orgTools.refresh")}</Button>}
        />
        {category && (
          <OrganizationSection
            title={category}
            testId="organization-tools-capability"
            actions={
              readinessMeta ? (
                <Badge tone={readinessMeta.tone} data-testid="org-tools-readiness-badge" data-readiness-state={readinessMeta.kind}>
                  {readinessKindLabel[readinessMeta.kind]}
                </Badge>
              ) : null
            }
          >
            <p role="status" className="px-5 py-4 text-13" data-readiness-state={readinessMeta?.kind ?? "loading"}>
              {!skillId ? t("orgTools.openFromSkill") : status === null ? t("orgTools.loading") : statusMessage[status]}
            </p>
          </OrganizationSection>
        )}

        <OrganizationSection
          title={isZh ? "能力分类与工具授权绑定" : "Capability category tool bindings"}
          description={isZh ? "将已接入的 MCP 或工具标识绑定到 Skill 所需能力分类，变更后实时生效。" : "Bind configured MCP or tool references to Work Skill capability categories."}
          testId="organization-tools-capability-grants"
        >
          <div className="flex flex-col gap-4 px-5 py-4 text-13">
            <form onSubmit={handleSubmitGrant} onChange={() => setFeedback(null)}>
              <fieldset disabled={busy || !bindings} className="flex min-w-0 flex-col gap-3 rounded-control border border-border bg-muted/30 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-12 font-medium text-foreground">
                      {isZh ? "能力分类 (capabilityCategory)" : "Capability category"}
                    </span>
                    <Input
                      value={grantCategory}
                      onChange={(e) => setGrantCategory(e.target.value)}
                      placeholder="knowledge.search"
                      data-testid="org-tools-grant-category"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-12 font-medium text-foreground">
                      {isZh ? "工具标识 (toolRef)" : "Tool reference (toolRef)"}
                    </span>
                    <Input
                      value={toolRef}
                      onChange={(e) => setToolRef(e.target.value)}
                      placeholder="mcp:knowledge-server"
                      data-testid="org-tools-grant-tool-ref"
                    />
                  </label>
                </div>

                {Array.isArray(servers) && servers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-12 text-muted-foreground">
                      {isZh ? "从已发现 MCP 选择：" : "Pick from MCP connections:"}
                    </span>
                    {servers.map((server) => {
                      const ref = `mcp:${server.serverId}`;
                      return (
                        <Button
                          key={server.serverId}
                          type="button"
                          aria-pressed={toolRef.trim() === ref}
                          className="h-auto max-w-full whitespace-normal break-all py-1"
                          variant={toolRef.trim() === ref ? "primary" : "outline"}
                          size="sm"
                          data-testid={`org-tools-pick-server-${server.serverId}`}
                          onClick={() => { setToolRef(ref); setFeedback(null); }}
                        >
                          {server.name} ({ref})
                        </Button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        aria-pressed={grantState === "granted"}
                        variant={grantState === "granted" ? "primary" : "outline"}
                        data-testid="org-tools-grant-state-granted"
                        onClick={() => { setGrantState("granted"); setFeedback(null); }}
                      >
                        {isZh ? "允许 (granted)" : "Granted"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        aria-pressed={grantState === "denied"}
                        variant={grantState === "denied" ? "destructive" : "outline"}
                        data-testid="org-tools-grant-state-denied"
                        onClick={() => { setGrantState("denied"); setFeedback(null); }}
                      >
                        {isZh ? "拒绝 (denied)" : "Denied"}
                      </Button>
                    </div>
                    <Checkbox
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                      label={isZh ? "启用该绑定" : "Enabled"}
                      data-testid="org-tools-grant-enabled"
                    />
                  </div>

                  <Button type="submit" disabled={unchanged || busy || !bindings} data-testid="org-tools-grant-submit">
                    {busy ? t("common.saving") : unchanged ? (isZh ? "绑定未改变" : "Binding unchanged") : (isZh ? "保存能力绑定" : "Save binding")}
                  </Button>
                </div>
              </fieldset>
            </form>

            {feedback === "saved" ? (
              <p role="status" className="text-12 text-success">{feedbackText.saved}</p>
            ) : feedback ? (
              <p role="alert" data-testid="org-tools-grant-error" className="text-12 text-destructive">{feedbackText[feedback]}</p>
            ) : null}

            {grants === null ? (
              <p role="status">{t("orgTools.loading")}</p>
            ) : grants === "denied" ? (
              <p role="alert" className="text-muted-foreground">
                {isZh ? "需要组织管理员权限查看和管理能力授权绑定。" : "Organization admin permission is required to manage capability grants."}
              </p>
            ) : grants === "error" ? (
              <p role="alert">{t("orgTools.unavailable")}</p>
            ) : grants.length === 0 ? (
              <p data-testid="org-tools-grants-empty" className="text-muted-foreground">
                {isZh ? "当前尚未配置工具能力绑定。" : "No tool capability bindings configured yet."}
              </p>
            ) : (
              <>
                <Input
                  type="search"
                  value={query}
                  aria-label={isZh ? "搜索工具授权绑定" : "Search tool bindings"}
                  placeholder={isZh ? "按能力分类或工具标识搜索" : "Search by category or tool reference"}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {matches?.length === 0 && <p role="status">{t("orgControlsRedesign.noMatches")}</p>}
                <ul className="flex flex-col gap-2" data-testid="org-tools-grant-list">
                  {matches?.map((item) => (
                    <li
                      key={`${item.category}:${item.toolRef}`}
                      data-testid="org-tools-grant-row"
                      className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-border p-3"
                    >
                      <div className="flex min-w-0 flex-col gap-1 break-all">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground">{item.category}</span>
                          <span className="text-muted-foreground">{item.toolRef}</span>
                          <Badge tone={item.grantState === "granted" ? "success" : "danger"}>
                            {item.grantState === "granted" ? (isZh ? "允许" : "Granted") : (isZh ? "拒绝" : "Denied")}
                          </Badge>
                          <Badge tone={item.enabled ? "primary" : "neutral"}>
                            {item.enabled ? (isZh ? "已启用" : "Enabled") : (isZh ? "已停用" : "Disabled")}
                          </Badge>
                        </div>
                        <span className="text-11 text-muted-foreground">
                          {item.updatedBy} · {new Date(item.updatedAt).toLocaleString(locale)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          data-testid="org-tools-grant-toggle-enabled"
                          onClick={() =>
                            void applyGrantMutation(() =>
                              upsertOrgToolCapabilityGrant({
                                category: item.category,
                                toolRef: item.toolRef,
                                enabled: !item.enabled,
                                grantState: item.grantState,
                              }),
                            )
                          }
                        >
                          {item.enabled ? (isZh ? "停用" : "Disable") : (isZh ? "启用" : "Enable")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          data-testid="org-tools-grant-toggle-state"
                          onClick={() =>
                            void applyGrantMutation(() =>
                              upsertOrgToolCapabilityGrant({
                                category: item.category,
                                toolRef: item.toolRef,
                                enabled: item.enabled,
                                grantState: item.grantState === "granted" ? "denied" : "granted",
                              }),
                            )
                          }
                        >
                          {item.grantState === "granted" ? (isZh ? "改为拒绝" : "Deny") : (isZh ? "改为允许" : "Grant")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          data-testid="org-tools-grant-delete"
                          onClick={() =>
                            void applyGrantMutation(() =>
                              deleteOrgToolCapabilityGrant({
                                category: item.category,
                                toolRef: item.toolRef,
                              }),
                            )
                          }
                        >
                          {isZh ? "移除" : "Remove"}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </OrganizationSection>

        <OrganizationSection title={t("orgTools.connections")} testId="organization-tools-connections">
          <div className="px-5 py-4 text-13">
            {servers === null ? <p role="status">{t("orgTools.loading")}</p>
              : servers === "error" ? <p role="alert">{t("orgTools.unavailable")}</p>
              : servers.length === 0 ? <p>{t("orgTools.noConnections")}</p>
              : (
                <ul className="flex flex-col gap-3">
                  {servers.map((server) => (
                    <li key={server.serverId} className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="break-all font-medium">{server.name}</span>
                      <span className="text-muted-foreground">{t("orgTools.toolCount", { count: server.toolCount })}</span>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        </OrganizationSection>
        <OrganizationSection>
          <div className="px-5 py-4"><StandingToolGrantsSection key={attempt} onBusyChange={setRevoking} /></div>
        </OrganizationSection>
      </OrganizationContent>
    </AppShell>
  );
}

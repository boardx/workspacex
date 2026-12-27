"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { workSkillMeta } from "@repo/contracts";
import { AdminNav } from "@/components/admin/admin-nav";
import { AppShell } from "@/components/shell/app-shell";
import { useSession } from "@/components/session/session-provider";
import { useAuthenticatedSessionScope } from "@/lib/authenticated-session-scope";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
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
import { matchesPeople, selectStyle } from "./people-controls";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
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
  const [view, setView] = useState("bindings");
  const [editor, setEditor] = useState<"new" | "edit" | null>(category ? "new" : null);
  const categoryInput = useRef<HTMLInputElement>(null);
  const toolInput = useRef<HTMLInputElement>(null);
  const decisionButton = useRef<HTMLButtonElement>(null);
  const pendingEditorFocus = useRef(!!category);
  const editorTrigger = useRef<HTMLButtonElement>(null);
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [toolTouched, setToolTouched] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [removal, setRemoval] = useState<OrgToolCapabilityGrantItem | null>(null);
  const [decision, setDecision] = useState("all");
  const [serverQuery, setServerQuery] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  useEffect(() => {
    const restoreTab = () => {
      const tab = new URLSearchParams(window.location.search).get("tab");
      setView(tab === "connections" || tab === "standing" ? tab : "bindings");
    };
    restoreTab();
    window.addEventListener("popstate", restoreTab);
    return () => window.removeEventListener("popstate", restoreTab);
  }, []);
  function selectTab(tab: string) {
    setView(tab);
    const url = new URL(window.location.href);
    if (tab === "bindings") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
  }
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
  const [feedback, setFeedback] = useState<"saved" | "removed" | "missing" | "invalid" | "denied" | "unregistered" | "failed" | null>(null);
  const feedbackText = {
    saved: t("state.saved"),
    removed: t("orgTools.removed"),
    missing: t("orgTools.bindingGone"),
    invalid: isZh ? "请填写合法的能力分类（如 knowledge.search）与工具标识。" : "Provide a valid capability category and tool reference.",
    denied: isZh ? "需要组织管理员权限才能修改工具能力绑定。" : "Organization admin permission is required.",
    unregistered: t("orgTools.unregistered"),
    failed: t("orgTools.unavailable"),
  };
  const bindings = typeof grants === "string" ? null : grants;
  const decisionLabel = (value: OrgToolCapabilityGrantState) =>
    value === "granted" ? (isZh ? "允许" : "Granted") : (isZh ? "拒绝" : "Denied");
  const search = matchesPeople(query);
  const serverMatches = matchesPeople(serverQuery);
  const visibleServers = Array.isArray(servers) ? servers.filter(server => serverMatches(server.name, server.serverId)) : [];
  const matches = bindings?.filter(({ category, toolRef, enabled, grantState, updatedBy }) =>
    (stateFilter === "all" || enabled === (stateFilter === "enabled")) &&
    (decision === "all" || grantState === decision) &&
    search(category, toolRef, updatedBy, decisionLabel(grantState),
      t(enabled ? "orgPeople.bindingEnabled" : "orgPeople.bindingDisabled")),
  );
  const existing = bindings?.find((item) => item.category === grantCategory.trim() && item.toolRef === toolRef.trim());
  const savedHidden = feedback === "saved" && existing && !matches?.includes(existing);
  const unchanged = existing?.enabled === enabled && existing.grantState === grantState;
  const editTargetGone = editor === "edit" && !!bindings && !existing;
  const canSubmitGrant = !!editor && !!bindings && !busy && !unchanged &&
    (editor === "edit" ? !!existing : !existing);
  useEffect(() => {
    // The API is an upsert. Never recreate a binding missing from a successful refresh.
    if (editTargetGone) {
      setEditor(null);
      setFeedback("missing");
    }
  }, [editTargetGone]);
  useEffect(() => {
    if (!pendingEditorFocus.current || !editor || !bindings || view !== "bindings" || busy || editTargetGone) return;
    pendingEditorFocus.current = false;
    (editor === "new" ? categoryInput : decisionButton).current?.focus();
  }, [editor, bindings, view, busy, editTargetGone]);
  const categoryHint = t("orgPeople.categoryHint", { limit: workSkillMeta.CapabilityCategory.maxLength! });
  const toolHint = t("orgPeople.toolHint", { limit: workSkillMeta.OrgToolCapabilityGrantRef.maxLength! });
  const invalidCategory = !workSkillMeta.CapabilityCategory.safeParse(grantCategory.trim()).success;
  const invalidTool = !workSkillMeta.OrgToolCapabilityGrantRef.safeParse(toolRef.trim()).success;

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

  const applyGrantMutation = async (fn: () => Promise<unknown>, success: "saved" | "removed" = "saved") => {
    if (busy || !bindings) return;
    setBusy(true);
    setFeedback(null);
    try {
      await fn();
      // Use the same cancellable reads as manual refresh so earlier responses cannot overwrite a write.
      setGrants(null);
      setStatus(null);
      setFeedback(success);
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

  function openEditor(item?: OrgToolCapabilityGrantItem) {
    if (item && editor === "edit") decisionButton.current?.focus();
    else pendingEditorFocus.current = true;
    setCategoryTouched(false);
    setToolTouched(false);
    setAttempted(false);
    setEditor(item ? "edit" : "new");
    setGrantCategory(item?.category ?? category ?? "");
    setToolRef(item?.toolRef ?? "");
    setGrantState(item?.grantState ?? "granted");
    setEnabled(item?.enabled ?? true);
    setFeedback(null);
  }

  function closeEditor() {
    setEditor(null);
    setFeedback(null);
    editorTrigger.current?.focus();
  }

  const handleSubmitGrant = (event: FormEvent) => {
    event.preventDefault();
    const targetCategory = grantCategory.trim();
    const targetTool = toolRef.trim();
    if (!canSubmitGrant) return;
    if (invalidCategory || invalidTool) {
      setAttempted(true);
      (invalidCategory ? categoryInput : toolInput).current?.focus();
      return;
    }
    const input = workSkillMeta.UpsertOrgToolCapabilityGrant.safeParse({
      category: targetCategory, toolRef: targetTool, enabled, grantState,
    });
    if (!input.success) {
      setFeedback("invalid");
      return;
    }
    void applyGrantMutation(async () => {
      await upsertOrgToolCapabilityGrant(input.data);
      setEditor(null);
    });
  };

  const readinessMeta = status ? READINESS_META[status] : null;

  return (
    <AppShell management previewRole={null} left={<AdminNav active="org-tools" />}>
      <OrganizationContent testId="organization-tools">
        <OrganizationPageHeader
          title={t("adminNavigation.item.org-tools")}
          description={t("orgPeople.bindingCount")}
          actions={<>
            <Button variant="outline" disabled={busy || revoking} onClick={() => { setFeedback(null); setAttempt((value) => value + 1); }}>{t("orgTools.refresh")}</Button>
            {view === "bindings" && bindings && (
              <Button variant={editor ? "outline" : "primary"} disabled={busy} ref={editorTrigger} data-testid="org-tools-edit-binding"
                aria-expanded={!!editor} aria-controls="org-binding-form"
                onClick={() => { if (editor) closeEditor(); else openEditor(); }}>
                {editor ? t("common.cancel") : <><Plus aria-hidden className="size-4" />{t("orgPeople.newBinding")}</>}
              </Button>
            )}
          </>}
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

        <Tabs value={view} onValueChange={selectTab}>
          <TabsList className="flex w-full flex-wrap gap-2">
            {([["bindings","orgPeople.bindings"],["connections","orgPeople.linkedTools"],["standing","orgProfile.grantsTitle"]] as const).map(([key,label]) =>
              <TabsTrigger key={key} value={key} onClick={()=>selectTab(key)} data-testid={"org-tools-"+key+"-tab"}>{t(label)}</TabsTrigger>)}
          </TabsList>
          <TabsContent value="bindings" forceMount hidden={view !== "bindings"}>
            <OrganizationSection
              testId="organization-tools-capability-grants"
            >
              <div className="flex flex-col gap-4 px-5 py-4 text-13">
                <form id="org-binding-form" hidden={!editor} noValidate onSubmit={handleSubmitGrant} onChange={() => setFeedback(null)}>
                  <fieldset disabled={busy || !bindings} className="flex min-w-0 flex-col gap-3 rounded-control border border-border bg-muted/30 p-4">
                    <legend className="px-1 text-14 font-medium">{t(editor === "edit" ? "orgPeople.editBinding" : "orgPeople.newBinding")}</legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="flex min-w-0 flex-col gap-1.5">
                        <label htmlFor="binding-category" className="text-12 font-medium text-foreground">
                          {isZh ? "能力分类" : "Capability category"}
                          {editor === "new" && <span aria-hidden="true" className="text-destructive"> *</span>}
                        </label>
                        <Input
                          id="binding-category" ref={categoryInput} required={editor === "new"}
                          aria-describedby={editor === "new" ? "binding-category-hint" : undefined}
                          onBlur={() => setCategoryTouched(true)}
                          aria-invalid={(attempted || categoryTouched) && invalidCategory}
                          value={grantCategory} readOnly={editor === "edit"}
                          onChange={(e) => setGrantCategory(e.target.value)}
                          placeholder="knowledge.search"
                          data-testid="org-tools-grant-category"
                        />
                        {editor === "new" && ((attempted || categoryTouched) && invalidCategory ? (
                          <span id="binding-category-hint" role="alert" className="text-12 text-destructive">
                            {grantCategory.trim() ? t("orgPeople.invalidCategory") : t("orgPeople.categoryRequired")} {categoryHint}
                          </span>
                        ) : <span id="binding-category-hint" className="text-12 text-muted-foreground">{categoryHint}</span>)}
                      </div>
                      <div className="flex min-w-0 flex-col gap-1.5">
                        <label htmlFor="binding-tool" className="text-12 font-medium text-foreground">
                          {isZh ? "工具标识" : "Tool reference (toolRef)"}
                          {editor === "new" && <span aria-hidden="true" className="text-destructive"> *</span>}
                        </label>
                        <Input
                          id="binding-tool" ref={toolInput} required={editor === "new"}
                          aria-describedby={editor === "new" ? "binding-tool-hint" : undefined}
                          onBlur={() => setToolTouched(true)}
                          aria-invalid={(attempted || toolTouched) && invalidTool}
                          value={toolRef} readOnly={editor === "edit"}
                          onChange={(e) => setToolRef(e.target.value)}
                          placeholder="mcp:knowledge-server"
                          data-testid="org-tools-grant-tool-ref"
                        />
                        {editor === "new" && ((attempted || toolTouched) && invalidTool ? (
                          <span id="binding-tool-hint" role="alert" className="text-12 text-destructive">
                            {toolRef.trim() ? t("orgPeople.toolTooLong") : t("orgPeople.toolRequired")} {toolHint}
                          </span>
                        ) : <span id="binding-tool-hint" className="text-12 text-muted-foreground">{toolHint}</span>)}
                        {editor === "new" && toolRef.length > 0 && <span className="text-right text-12 tabular-nums text-muted-foreground">
                          {toolRef.trim().length} / {workSkillMeta.OrgToolCapabilityGrantRef.maxLength}
                        </span>}
                      </div>
                    </div>

                    {editor !== "edit" && Array.isArray(servers) && servers.length > 0 && (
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
                            ref={decisionButton} aria-pressed={grantState === "granted"}
                            variant={grantState === "granted" ? "primary" : "outline"}
                            data-testid="org-tools-grant-state-granted"
                            onClick={() => { setGrantState("granted"); setFeedback(null); }}
                          >
                            {isZh ? "允许" : "Granted"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            aria-pressed={grantState === "denied"}
                            variant={grantState === "denied" ? "destructive" : "outline"}
                            data-testid="org-tools-grant-state-denied"
                            onClick={() => { setGrantState("denied"); setFeedback(null); }}
                          >
                            {isZh ? "拒绝" : "Denied"}
                          </Button>
                        </div>
                        <Checkbox
                          checked={enabled}
                          onChange={(e) => setEnabled(e.target.checked)}
                          label={isZh ? "启用该绑定" : "Enabled"}
                          data-testid="org-tools-grant-enabled"
                        />
                      </div>

                      {editor === "new" && existing && <div className="flex flex-wrap items-center gap-2 text-12">
                        <span role="status">{t("orgPeople.existingBinding")}</span>
                        <Button type="button" size="sm" variant="outline" onClick={()=>openEditor(existing)}>{t("orgPeople.editBinding")}</Button>
                      </div>}
                      <div className="flex flex-wrap gap-2">
                      <Button type="button" variant="outline" data-testid="binding-cancel" onClick={closeEditor}>
                        {t("common.cancel")}
                      </Button>
                      <Button type="submit" disabled={!canSubmitGrant} data-testid="org-tools-grant-submit">
                        {busy ? t("common.saving") : editor === "edit" && unchanged ? (isZh ? "绑定未改变" : "Binding unchanged") : (isZh ? "保存能力绑定" : "Save binding")}
                      </Button>
                      </div>
                    </div>
                    {(!enabled || grantState === "denied") &&
                      <p role="status" data-testid="binding-impact" className="text-12 text-muted-foreground">
                        {t(enabled ? "orgTools.denyImpact" : "orgTools.disabledImpact")}
                      </p>}
                  </fieldset>
                </form>

                {feedback === "saved" || feedback === "removed" ? (
                  <p role="status" className="text-12 text-success">
                    {savedHidden ? t("orgTools.savedHidden") : feedbackText[feedback]}
                  </p>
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
                    <div className="flex flex-wrap items-center gap-3">
                    <Input
                      type="search" className="min-w-0 flex-1 basis-64"
                      value={query}
                      aria-label={isZh ? "搜索工具授权绑定" : "Search tool bindings"}
                      placeholder={t("orgPeople.toolSearch")}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                    <select aria-label={t("orgPeople.status")} value={stateFilter} onChange={event => setStateFilter(event.target.value)}
                      className="rounded-md border border-border bg-background px-3 py-2 text-13">
                      <option value="all">{t("orgPeople.allStatuses")}</option>
                      <option value="enabled">{t("orgPeople.bindingEnabled")}</option>
                      <option value="disabled">{t("orgPeople.bindingDisabled")}</option>
                    </select>
                    <select className={selectStyle} aria-label={t("orgPeople.grantDecision")} value={decision} onChange={event => setDecision(event.currentTarget.value)}>
                      <option value="all">{t("orgPeople.allDecisions")}</option>
                      <option value="granted">{decisionLabel("granted")}</option>
                      <option value="denied">{decisionLabel("denied")}</option>
                    </select>
                    {(query || decision !== "all" || stateFilter !== "all") && <Button variant="ghost" size="sm"
                      onClick={() => { setQuery(""); setStateFilter("all"); setDecision("all"); }}>{t("orgPeople.reset")}</Button>}
                    <span className="text-12 text-muted-foreground">{t("orgPeople.bindingMatches", { count: matches?.length ?? 0 })}</span>
                    </div>
                    {matches?.length === 0 && <p role="status">{t("orgControlsRedesign.noMatches")}</p>}
                    <ul className="divide-y divide-border" data-testid="org-tools-grant-list">
                      {matches?.map((item) => (
                        <li key={`${item.category}:${item.toolRef}`} data-testid="org-tools-grant-row"
                          className="flex flex-wrap items-center gap-3 py-4 text-13 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto_minmax(0,1fr)_auto]">
                          <span className="break-all font-medium">{item.category}</span>
                          <code className="break-all text-12 text-muted-foreground">{item.toolRef}</code>
                          <Badge tone={item.grantState === "granted" ? "primary" : "warning"}>
                            {decisionLabel(item.grantState)}
                          </Badge>
                          <Badge tone={item.enabled ? "success" : "neutral"}>
                            {t(item.enabled ? "orgPeople.bindingEnabled" : "orgPeople.bindingDisabled")}
                          </Badge>
                          <div className="break-all text-12 text-muted-foreground">
                            <p>{item.updatedBy}</p>
                            <time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleString(locale)}</time>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button size="sm" variant="outline" disabled={busy} data-testid="org-tools-grant-edit"
                              onClick={() => openEditor(item)}>{t("orgPeople.editBinding")}</Button>
                            <Button size="sm" variant="ghost" className="text-destructive" disabled={busy}
                              data-testid="org-tools-grant-delete"
                              onClick={() => setRemoval(item)}>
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

          </TabsContent>
          <TabsContent forceMount value="connections" hidden={view !== "connections"}>
            <OrganizationSection title={t("orgTools.connections")} testId="organization-tools-connections">
              <div className="px-5 py-4 text-13">
                {servers === null ? <p role="status">{t("orgTools.loading")}</p>
                  : servers === "error" ? <p role="alert">{t("orgTools.unavailable")}</p>
                  : servers.length === 0 ? <p>{t("orgTools.noConnections")}</p>
                  : (
                    <ul className="flex flex-col gap-3">
                      <li><Input type="search" aria-label={t("orgPeople.searchMcp")} placeholder={t("orgPeople.searchMcp")}
                        value={serverQuery} onChange={e => setServerQuery(e.currentTarget.value)} /></li>
                      {!visibleServers.length && <li role="status">{t("orgControlsRedesign.noMatches")}</li>}
                      {visibleServers.map((server) => (
                        <li key={server.serverId} className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="break-all"><p className="font-medium">{server.name}</p>
                            <code className="text-12 text-muted-foreground">mcp:{server.serverId}</code></div>
                          <span className="text-muted-foreground">{t("orgTools.toolCount", { count: server.toolCount })}</span>
                        </li>
                      ))}
                    </ul>
                  )}
              </div>
            </OrganizationSection>
          </TabsContent>
          <TabsContent forceMount value="standing" hidden={view !== "standing"}>
            <OrganizationSection>
              <div className="px-5 py-4"><StandingToolGrantsSection key={attempt} onBusyChange={setRevoking} /></div>
            </OrganizationSection>
          </TabsContent>
        </Tabs>
        <Dialog open={!!removal} onOpenChange={open => { if(!open) setRemoval(null); }}>
          {removal && <DialogContent>
            <DialogTitle>{t("orgPeople.removeBinding")}</DialogTitle>
            <DialogDescription className="break-all">
              {t("orgPeople.confirmRemoval", { category:removal.category, tool:removal.toolRef })}
            </DialogDescription>
            <DialogFooter>
              <Button variant="outline" onClick={()=>setRemoval(null)}>{t("adminCommon.cancel")}</Button>
              <Button disabled={busy || !bindings?.includes(removal)} data-testid="org-tools-confirm-delete" onClick={()=>{
                setRemoval(null);
                void applyGrantMutation(async () => {
                  await deleteOrgToolCapabilityGrant({category: removal.category, toolRef: removal.toolRef});
                  if (existing === removal) setEditor(null);
                }, "removed");
              }}>{t("orgPeople.removeBinding")}</Button>
            </DialogFooter>
          </DialogContent>}
        </Dialog>
      </OrganizationContent>
    </AppShell>
  );
}

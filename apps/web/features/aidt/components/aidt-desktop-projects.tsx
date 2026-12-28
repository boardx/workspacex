"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { project } from "@repo/contracts";
import { Button } from "@/components/ui/button";
import { useOptionalSession } from "@/components/session/session-provider";
import { useIsLocalEdition } from "@/lib/edition";
import { GUEST_LOCAL_OFFLINE_TOKEN, GUEST_LOCAL_ORG_ID } from "@/lib/guest-workspace-store";
import { isLocalAccountToken } from "@/lib/local-account";
import { useI18n } from "@/lib/i18n/provider";
import type { ProjectListItem } from "@/lib/live-projects";
import { subscribeModelPolicyChange } from "@/lib/model-routing-policy";
import { isAidtModuleEnabled } from "../lib/aidt-module-config";
import { AIDT_PROJECT_TAG, isAidtProject } from "../lib/project-aidt";
import { AidtStudioFrame } from "./aidt-studio-frame";

type Props = { projectId?: string; children: React.ReactNode };
const directory = (orgId: string) => "/_aidt/api/local-projects?orgId=" + encodeURIComponent(orgId);
const sqliteId = /^proj-[0-9a-f]{32}$/;

// Only the Core local-only import endpoint gets an explicit bearer. Never send
// it to the studio engine or use the mode-dependent /api/projects for import.
const localRequest = { credentials: "omit", redirect: "error", cache: "no-store" } as const;

async function localProjectAccess(signal: AbortSignal) {
  const response = await fetch("/_core/mode", { ...localRequest, signal });
  if (response.status === 404) return null; // Standalone local web without a desktop gateway.
  if (!response.ok) throw new Error("MODE_UNAVAILABLE");
  const mode = await response.json();
  if (mode?.ok !== true || !["local-only", "cloud-online", "cloud-offline", "guest-offline"].includes(mode.mode)) {
    throw new Error("MODE_UNAVAILABLE");
  }
  if (mode.mode !== "local-only") return null;
  // Older or isolated gateways may serve the current directory without the authenticated import API.
  if (mode.aidt_legacy_import === true) return { canImport: true };
  // A selectable account region already guarantees there is no upstream API.
  // In isolated/custom installations verify that the gateway owns /api itself.
  if (mode.cloud_region_selectable === true) return { canImport: false };
  const status = await fetch("/_core/status", { ...localRequest, signal });
  if (!status.ok) throw new Error("GATEWAY_UNAVAILABLE");
  const core = await status.json();
  if (core?.ok !== true || typeof core.api_upstream !== "string") throw new Error("GATEWAY_UNAVAILABLE");
  return core.api_upstream.trim() ? null : { canImport: false };
}

// Reset scoped UI on credential rotations without exposing a bearer in React keys.
export function useAidtSessionGeneration(token?: string) {
  const active = React.useRef({ token, generation: 0 });
  if (active.current.token !== token) active.current = { token, generation: active.current.generation + 1 };
  return active.current.generation;
}

export function AidtDesktopProjects({ projectId, children }: Props) {
  const desktop = useIsLocalEdition();
  const context = useOptionalSession();
  const session = context?.session;
  const generation = useAidtSessionGeneration(session?.sessionToken);
  if (!desktop || !isAidtModuleEnabled() || !session?.userId || !session.currentOrgId ||
      !session.sessionToken || session.sessionToken === GUEST_LOCAL_OFFLINE_TOKEN) return <>{children}</>;
  const orgId = session.currentOrgId;
  // The old SQLite API treats guest-local-org (and an empty filter) as ALL organizations.
  const hasOrg = context?.status === "authenticated" && orgId.trim() === orgId &&
    !isLocalAccountToken(session.sessionToken) && !["guest-local-user", "local-guest-user"].includes(session.userId) &&
    orgId !== GUEST_LOCAL_ORG_ID && session.orgIds?.includes(orgId);
  return <DesktopSource key={JSON.stringify([session.userId, orgId, generation, hasOrg, projectId])}
    orgId={hasOrg ? orgId : null} projectId={projectId}>{children}</DesktopSource>;
}

function DesktopSource({ orgId, projectId, children }: Props & { orgId: string | null }) {
  const { locale, t } = useI18n();
  const [source, setSource] = React.useState<"checking" | "local" | "local-changed" | "host" | "host-changed" | "failed">("checking");
  const [canImport, setCanImport] = React.useState(false);
  const [revision, retry] = React.useReducer(n => n + 1, 0);
  React.useEffect(() => {
    if (!["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname)) {
      setSource("host");
      return;
    }
    let active: AbortController | undefined;
    const check = () => {
      active?.abort();
      active = new AbortController();
      const { signal } = active;
      void localProjectAccess(signal).then(local => {
        if (signal.aborted) return;
        if (local) setCanImport(local.canImport);
        // A model change must not tear down an active recorder or an unsaved draft.
        setSource(current => {
          // The hosted lobby has no recorder. Change its creation flow immediately.
          if (local) return projectId && current.startsWith("host") ? "host-changed" : "local";
          return current.startsWith("local") ? "local-changed" : "host";
        });
      }).catch(() => {
        if (!signal.aborted) setSource(current =>
          current.startsWith("local") || (projectId && current.startsWith("host")) ? current : "failed");
      });
    };
    check();
    const stop = subscribeModelPolicyChange(check);
    return () => { stop(); active?.abort(); };
  }, [projectId, revision]);
  if (source === "checking") return <p role="status" className="p-4">{t("aidtHost.workspace.loadingProject")}</p>;
  if (source === "failed") return <div className="space-y-3 p-4" role="alert">
    <p>{locale === "en" ? "Cannot check the desktop workspace mode." : "无法确认客户端工作区模式。"}</p>
    <Button variant="outline" onClick={retry}>{t("aidtHost.home.retry")}</Button>
  </div>;
  // Keep the same parent and child position when toggling either notice. A
  // cloud group URL cannot be opened locally, so leave it via the project list.
  return <div className={source === "host" ? "contents" : "flex h-full min-h-0 flex-col"}>
    {source === "host-changed" && <div role="status" className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-2 text-13">
      {locale === "en" ? "Local mode is on. Before leaving, finish recording and copy unsaved edits or return to cloud mode to save."
        : "已切换到本机模式。离开前，请先结束录音并复制未保存的内容，或切回云端模式保存。"}
      <Button size="sm" asChild><Link href="/aidt" prefetch={false}>{locale === "en" ? "Switch workspace" : "切换工作区"}</Link></Button>
    </div>}
    {source === "local-changed" && <div role="status" className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-2 text-13">
      {locale === "en" ? "Mode changed. Save your work and finish recording before leaving." : "模式已切换。离开本机工作坊前，请先保存内容并结束录音。"}
      <Button size="sm" onClick={() => setSource("host")}>{locale === "en" ? "Switch workspace" : "切换工作区"}</Button>
    </div>}
    {source === "host" || source === "host-changed" ? children : orgId
      ? <LocalDirectory orgId={orgId} canImport={canImport} projectId={projectId} />
      : <UnavailableLink />}
  </div>;
}

async function readPreviousProjects(orgId: string, token: string, signal: AbortSignal) {
  const result = await fetch("/_core/aidt/legacy-projects?orgId=" + encodeURIComponent(orgId), {
    ...localRequest, signal, headers: { Authorization: `Bearer ${token}` },
  });
  if (!result.ok) throw new Error("LOCAL_PROJECTS_UNAVAILABLE");
  const rows: unknown = await result.json();
  if (!Array.isArray(rows)) throw new Error("LOCAL_PROJECTS_UNAVAILABLE");
  const projects: ProjectListItem[] = [];
  let incomplete = false;
  for (const raw of rows) {
    const parsed = project.ProjectListItem.safeParse(raw);
    if (!parsed.success) { incomplete = true; continue; }
    const row = parsed.data;
    // These are organization-scoped device records, not proof of cloud membership.
    if (sqliteId.test(row.id) && isAidtProject(row) && row.status === "active" &&
      row.readOnlyReason === null && row.members?.length === 1 && row.members[0]?.userId === "local-guest-user") {
      projects.push(row);
    }
  }
  return { projects, incomplete };
}

function LocalDirectory({ orgId, canImport, projectId }: { orgId: string; canImport: boolean; projectId?: string }) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const query = useSearchParams();
  const unsupported = projectId !== undefined && (!canImport || !sqliteId.test(projectId) ||
    ["group", "members", "step", "entity", "entityRevision"].some(key => query.has(key)));
  const [revision, retry] = React.useReducer(n => n + 1, 0);
  const [existing, setExisting] = React.useState<Set<string> | null>();
  const [opened, setOpened] = React.useState<string>();
  const [view, setView] = React.useState<"list" | "import" | "inside">("list");
  const onListChange = React.useCallback((atList: boolean) => {
    setView(current => atList ? (current === "inside" ? "list" : current) : "inside");
  }, []);
  const onImportPrevious = React.useCallback(() => {
    setView(current => current === "list" ? "import" : current);
  }, []);
  const onOpen = React.useCallback((id: string) => {
    setView("inside");
    setOpened(id);
    if (!projectId) setExisting(ids => new Set(ids).add(id));
  }, [projectId]);

  React.useEffect(() => {
    if (unsupported) return;
    const controller = new AbortController();
    const { signal } = controller;
    setExisting(undefined);
    void fetch(directory(orgId), { ...localRequest, signal }).then(async result => {
      if (!result.ok) throw new Error("ENGINE_UNAVAILABLE");
      const catalog = await result.json();
      // Older engines ignore the scope and return every device project.
      if (catalog?.orgId !== orgId || !Array.isArray(catalog.projects) ||
          catalog.projects.some((row: { orgId?: string }) => row.orgId !== orgId)) throw new Error("ENGINE_UNAVAILABLE");
      if (!signal.aborted) setExisting(new Set(catalog.projects.map((item: { id: string }) => item.id)));
    }).catch(() => { if (!signal.aborted) setExisting(null); });
    return () => controller.abort();
  }, [orgId, unsupported, revision]);

  if (unsupported) return <UnavailableLink />;
  if (existing === null) return <div role="alert" className="space-y-3 p-4">
    <p>{en ? "Cannot load local projects. Restart or update the desktop app." : "本机项目服务不可用，请重启或更新客户端。"}</p>
    <Button variant="outline" onClick={retry}>{t("aidtHost.home.retry")}</Button>
  </div>;
  if (!existing) return <p role="status" className="p-4">{t("aidtHost.workspace.loadingProject")}</p>;
  // Only an explicit import or a legacy deep link needs the previous SQLite directory.
  // Keep the iframe URL stable when entering a group or dismissing the import panel.
  return <>
    {canImport && (projectId ? !opened : view === "import") && <PreviousProjects
      orgId={orgId} projectId={projectId} existing={existing} onOpen={onOpen} onClose={() => setView("list")} />}
    {(!projectId || opened) && <AidtStudioFrame key={opened} localDirectory={{
      orgId, projectId: opened, onListChange: projectId ? undefined : onListChange,
      onImportPrevious: !projectId && canImport ? onImportPrevious : undefined,
    }} />}
  </>;
}

function UnavailableLink() {
  const { t, locale } = useI18n();
  return <div role="alert" className="space-y-3 p-4">
    <p>{locale === "en" ? "This link is unavailable locally. For a cloud project, switch to cloud mode." : "本机无法打开此链接。如需访问云端项目，请切换到云端模式。"}</p>
    <Link href="/aidt" className="underline">{t("aidtHost.home.navLobby")}</Link>
  </div>;
}

function PreviousProjects({ orgId, projectId, existing, onOpen, onClose }: {
  orgId: string; projectId?: string; existing: Set<string>; onOpen: (id: string) => void; onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const token = useOptionalSession()?.session?.sessionToken;
  const [revision, retry] = React.useReducer(n => n + 1, 0);
  const [pending, setPending] = React.useState<ProjectListItem[]>();
  const [incomplete, setIncomplete] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [failure, setFailure] = React.useState<"conflict" | "failed" | null>(null);
  const write = React.useRef<AbortController>();

  React.useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setIncomplete(false);
    setPending(undefined);
    if (!token) return;
    void readPreviousProjects(orgId, token, signal).then(({ projects, incomplete }) => {
      if (signal.aborted) return;
      const matching = projectId ? projects.filter(row => row.id === projectId) : projects;
      if (projectId && matching.length === 1 && existing.has(projectId)) { onOpen(projectId); return; }
      setPending(matching.filter(row => !existing.has(row.id)));
      setIncomplete(incomplete);
    }).catch(() => { if (!signal.aborted) setIncomplete(true); });
    return () => { controller.abort(); write.current?.abort(); };
  }, [orgId, token, projectId, existing, onOpen, revision]);

  async function open(row: ProjectListItem) {
    if (write.current) return;
    const controller = new AbortController();
    write.current = controller;
    const { signal } = controller;
    setSaving(true);
    setFailure(null);
    try {
      if (!(await localProjectAccess(signal))?.canImport) throw new Error("MODE_CHANGED");
      if (signal.aborted) return;
      const result = await fetch(directory(orgId), {
        ...localRequest, signal, method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ importId: row.id, title: row.name, tags: row.tags.filter(tag => tag !== AIDT_PROJECT_TAG), members: [] }),
      });
      if (result.status === 409) {
        if (!signal.aborted) setFailure("conflict");
        return;
      }
      const receipt = result.ok && await result.json();
      if (receipt?.orgId !== orgId || receipt.project?.orgId !== orgId || receipt.project.id !== row.id) throw new Error("IMPORT_FAILED");
      if (!signal.aborted) onOpen(row.id);
    } catch { if (!signal.aborted) setFailure("failed"); }
    finally {
      write.current = undefined;
      if (!signal.aborted) setSaving(false);
    }
  }

  if (projectId && !incomplete && pending?.length === 0) return <UnavailableLink />;
  return <section className="max-h-48 shrink-0 space-y-2 overflow-y-auto border-b border-border bg-muted/30 px-5 py-3 text-13">
    {!projectId && <div className="flex items-center justify-between">
      <strong>{en ? "Import previous projects" : "导入旧项目"}</strong>
      <Button disabled={saving} variant="ghost" size="sm" onClick={onClose}>{en ? "Close" : "关闭"}</Button>
    </div>}
    {!incomplete && !pending && <p role="status">{t("aidtHost.workspace.loadingProject")}</p>}
    {!incomplete && pending?.length === 0 && <p role="status">{en ? "No previous projects to import." : "没有可导入的旧项目。"}</p>}
    {incomplete && <div role="alert" className="flex items-center gap-3">
      <p>{pending
        ? (en ? "Some previous project records are incomplete." : "部分旧项目记录不完整。")
        : (en ? "Cannot load the previous project list. Check your login and local mode." : "无法读取旧项目列表，请检查登录状态和本机模式。")}</p>
      <Button disabled={saving} size="sm" variant="outline" onClick={retry}>{t("aidtHost.home.retry")}</Button>
    </div>}
    {pending && pending.length > 0 && <p className="text-muted-foreground">{en ? "Opening copies the title and tags to this organization’s local projects on this device." : "打开后，旧项目名称和标签会复制到当前组织在本机的项目列表中。"}</p>}
    {pending?.map(row => <div key={row.id} className="flex items-center gap-3">
      <strong className="truncate">{row.name}</strong>
      <Button size="sm" disabled={saving} onClick={() => void open(row)}>{en ? "Open in local workshop" : "在本机工作坊打开"}</Button>
    </div>)}
    {failure === "failed" && <p role="alert">{en ? "Unable to open. Retry to continue." : "打开失败，请重试。"}</p>}
    {failure === "conflict" && <p role="alert">
      {en ? "This device already has data for this project. Check Unassigned projects or switch to the original organization."
        : "本机已有此项目的数据。请在项目列表中查看「未归属的本机项目」，或切换回原组织。"}
    </p>}
    {projectId && <Link href="/aidt" className="underline">{t("aidtHost.home.navLobby")}</Link>}
  </section>;
}

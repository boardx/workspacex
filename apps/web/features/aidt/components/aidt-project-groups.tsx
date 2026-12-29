"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Layers, Plus, RefreshCw, Search, UsersRound } from "lucide-react";
import { operations, type AidtGroupSummary } from "@repo/contracts/aidt-groups";
import { groupResultLabel, groupSearchLabel, groupStepsHint, matchesGroupDetails } from "../../../../aidt-studio/web/projectDirectory";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { AidtFormDialogContent } from "./aidt-form-dialog";
import { AidtGroupForm } from "./aidt-group-form";
import type { NonWorkshopMemberEntry } from "@/lib/live-project-collaborators";
import formStyles from "./aidt-group-form.module.css";
import { QuickLanguageToggle } from "@/components/shell/language-switcher";
import { apiRequest, ApiError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import { aidtHref } from "../lib/project-aidt";
import { groupMemberName } from "../lib/aidt-group-member-name";
import { AidtGroupCard } from "./aidt-group-card";
import { AidtProjectMembers } from "./aidt-project-members";
import { AidtStudioFrame } from "./aidt-studio-frame";
import { AidtSheetBrand } from "./aidt-sheet-brand";
import styles from "./aidt-projects.module.css";

const directoryQuery = { includeCreator: "1" };
export type AidtGroupFilters = { query: string; status: string; tag: string };

type Props = {
  projectId: string;
  projectName: string;
  projectTags?: readonly string[];
  projectMembers: readonly NonWorkshopMemberEntry[];
  onProjectMembersChange: (members: readonly NonWorkshopMemberEntry[]) => void;
  orgId: string;
  userId: string;
  sessionToken: string;
  owner: boolean;
  admin?: boolean;
  readOnly: boolean;
  readOnlyLabel?: string;
  initialFilters?: AidtGroupFilters;
  onRefreshProject?: (filters?: AidtGroupFilters) => void;
  refreshing?: boolean;
  hasGroupEngine?: boolean;
};

export function AidtProjectGroups({ projectId, projectName, projectTags, projectMembers, onProjectMembersChange, orgId, userId, sessionToken, owner, admin, readOnly, readOnlyLabel, initialFilters, onRefreshProject, refreshing, hasGroupEngine }: Props) {
  const { locale } = useI18n();
  const en = locale === "en";
  const search = useSearchParams();
  const groupId = search.get("group");
  const start = search.get("start") ?? "";
  const target = /^(?:[1-7]|review)$/.test(start) ? start : "";
  const membersTab = search.get("members") === "1";
  const url = aidtHref(projectId);
  const listPath = operations.list.path.replace(":projectId", encodeURIComponent(projectId));
  const [directory, setDirectory] = React.useState<AidtGroupSummary[]>();
  const [failed, setFailed] = React.useState(false);
  const [revision, reload] = React.useReducer((value: number) => value + 1, 0);
  const [editor, setEditor] = React.useState<"new" | AidtGroupSummary | null>(null);
  const existing = editor && editor !== "new" ? editor : undefined;
  const searchInput = React.useRef<HTMLInputElement>(null);
  const [query, setQuery] = React.useState(initialFilters?.query ?? "");
  const [status, setStatus] = React.useState(initialFilters?.status ?? "all");
  const [tag, setTag] = React.useState(initialFilters?.tag ?? "");
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const canManage = (owner || !!admin) && !readOnly;
  const canManageGroup = (group: AidtGroupSummary) => canManage || (!readOnly && group.creatorId === userId);
  // Legacy servers that omit creatorId don't support member edits.
  const canEdit = (group: AidtGroupSummary) => canManageGroup(group) ||
    (!readOnly && group.creatorId !== undefined && group.canOpen && group.memberIds.includes(userId));
  const canAssign = existing ? canManageGroup(existing) : canManage;
  const restriction = readOnly ? readOnlyLabel ?? (en ? "Read only" : "当前项目只读") : undefined;

  React.useEffect(() => {
    const abort = new AbortController();
    setFailed(false);
    setDirectory(undefined);
    setError("");
    if (membersTab) return;
    void apiRequest<unknown>(listPath, { sessionToken, query: directoryQuery, signal: abort.signal }).then(data => {
      if (abort.signal.aborted) return;
      const groups = operations.list.out.parse(data).groups;
      setDirectory(groups);
      setTag(current => current && groups.some(group => group.tags?.includes(current)) ? current : "");
    }).catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [projectId, listPath, sessionToken, revision, membersTab, groupId]);

  const membersById = React.useMemo(() => new Map(
    projectMembers.map(m => [m.userId, m]),
  ), [projectMembers]);
  const groups = directory ?? [];
  const myGroup = groups.find(g => g.memberIds.includes(userId));
  // Older servers force self-enrollment on every create and omit creatorId entirely.
  const canCreate = !readOnly && (canManage || !myGroup || myGroup.creatorId !== undefined);
  const selected = groups.find(g => g.id === groupId);
  const tags = [...new Set(groups.flatMap(g => g.tags ?? []))];
  const filtered = !!query.trim() || !!tag || status !== "all";
  const visible = groups.filter(group => {
    const done = group.completedSteps === 6 && group.reported;
    if (status !== "all" && (status === "done") !== done) return false;
    if (tag && !group.tags?.includes(tag)) return false;
    return !query || matchesGroupDetails(query, group, group.memberIds.map(id => groupMemberName(membersById.get(id), en)));
  });
  const searchLabel = groupSearchLabel(en);
  function refreshGroups() {
    if (onRefreshProject) onRefreshProject({ query, status, tag });
    else reload();
  }
  function clearFilters() { setQuery(""); setStatus("all"); setTag(""); }
  function closeEditor() { setEditor(null); setError(""); }

  async function save(kind: "join" | "create" | "edit", id: string, body: unknown) {
    if (saving || readOnly || (kind === "create" && !canCreate) ||
      (kind === "edit" && (!existing || !canEdit(existing)))) return;
    setSaving(true);
    setError("");
    try {
      const op = operations[kind];
      const path = op.path.replace(":projectId", encodeURIComponent(projectId)).replace(":groupId", encodeURIComponent(id));
      const { group } = op.out.parse(await apiRequest<unknown>(path, { method: op.method, body, sessionToken, query: directoryQuery }));
      setDirectory(prev => prev && (kind === "create" ? [group, ...prev] : prev.map(g => g.id === group.id ? group : g)));
      if (kind !== "join") clearFilters();
      closeEditor();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409
        ? en ? "The group or its roster changed. Refresh the list." : "小组或成员分配已变更，请刷新列表后重试。"
        : en ? "Unable to save. Check your access and retry." : "保存失败，请检查权限后重试。");
    } finally {
      setSaving(false);
    }
  }

  if (!membersTab && selected?.canOpen) {
    return <AidtStudioFrame key={selected.id} groupScope={{ projectId, groupId: selected.id, hasGroupEngine }} start={target} />;
  }

  return <section className={styles.page} data-testid="aidt-project-groups">
    <header className={styles.bar}>
      <Link href="/aidt"><ArrowLeft size={16} />{en ? "My projects" : "我的项目"}</Link>
      <AidtSheetBrand />
      <QuickLanguageToggle testId="aidt-project-language-toggle" className="min-h-9 min-w-9 text-12" />
    </header>
    <main className={styles.content}>
      <header className={`${styles.hero} ${styles.detail}`}>
        <div>
          <p className={styles.kicker}>AIDT · {en ? "Project" : "项目"}</p>
          <h1>{projectName}</h1>
        </div>
        {!membersTab && directory && <div className={styles.actions}>
          <button type="button" className={styles.secondary} disabled={saving} onClick={refreshGroups}
            aria-label={en ? "Refresh groups" : "刷新小组"}>
            <RefreshCw size={15} aria-hidden />{en ? "Refresh" : "刷新"}
          </button>
          {canManage && <Link href={url + "?members=1"} className={styles.secondary}><UsersRound size={16} />{en ? "Invite project members" : "邀请项目成员"}</Link>}
          {canCreate && <button type="button" className={formStyles.create} disabled={saving} onClick={() => { setError(""); setEditor("new"); }}>
            <Plus size={17} aria-hidden />{en ? "New group" : "新建小组"}
          </button>}
        </div>}
      </header>
      <nav className={styles.tabs} aria-label={en ? "Project" : "项目"}>
        <Link href={url} title={groupStepsHint(en)} aria-current={!membersTab ? "page" : undefined}><Layers size={17} />{en ? "Groups" : "项目小组"}</Link>
        <Link href={url + "?members=1"} aria-current={membersTab ? "page" : undefined}><UsersRound size={17} />{en ? "Project members" : "项目成员"}</Link>
      </nav>
      {membersTab ? <AidtProjectMembers projectId={projectId} orgId={orgId} userId={userId} canManage={canManage} owner={owner}
        projectMembers={projectMembers} refreshing={refreshing}
        readOnlyLabel={restriction} onRefreshProject={onRefreshProject} sessionToken={sessionToken} onChanged={reload} onProjectMembersChange={onProjectMembersChange} />
        : failed ? <div role="alert" className={styles.notice}>
          {en ? "Could not load groups." : "暂时无法加载小组。"}
          <button className={styles.secondary} onClick={reload}>{en ? "Retry" : "重试"}</button>
        </div>
        : !directory ? <p role="status">{en ? "Loading groups…" : "正在加载小组…"}</p>
        : <>
          {groupId && <p role="alert" className={styles.notice}>{en ? "This group is unavailable. Check your membership." : "无法打开该小组，请确认小组和成员身份。"}</p>}
          {restriction && <p className={styles.hint}>{restriction}</p>}
          {!readOnly && !canManage && groups.length > 0 && !myGroup && <p className={styles.hint}>
            {en ? "Join a group to edit its details. You can also edit groups you created." : "加入小组后可编辑本组资料。你也可以编辑自己创建的小组。"}
          </p>}
          {!readOnly && !canManage && myGroup && myGroup.creatorId === undefined && <p className={styles.hint}>
            {en ? "The server did not return group creator information. Ask a project administrator to edit the group."
              : "服务端未返回小组创建人信息，暂时无法确认编辑权限。请联系项目管理员协助编辑。"}
          </p>}
          {!readOnly && !canManage && myGroup?.creatorId === null && <p className={styles.hint}>
            {en ? `“${myGroup.name}” has no recorded creator. You can edit group details. Ask the project founder to assign a creator to manage members.`
              : `「${myGroup.name}」尚未记录创建人。你可以编辑小组资料，如需管理组员，请联系项目创始人指定创建人。`}
          </p>}
          {!groups.length && <div className={styles.empty}>
            <Layers size={32} />
            <h2>{en ? "No groups yet" : "项目里还没有小组"}</h2>
            {!readOnly && <p>{en ? "Create a group to start a workshop." : "新建小组后就可以进入 AIDT 工作坊。"}</p>}
          </div>}
          {error && !editor && <div role="alert" className={styles.notice}>{error}<button onClick={refreshGroups}>{en ? "Refresh" : "刷新"}</button></div>}
          {!!groups.length && <div className={formStyles.filters}>
            <label className={formStyles["group-search"]}>
              <Search size={16} aria-hidden />
              <Input type="search" ref={searchInput} value={query} aria-label={searchLabel} placeholder={searchLabel}
                onChange={event => setQuery(event.target.value)} />
            </label>
            <div>
              {[["all", en ? "All" : "全部"], ["active", en ? "In progress" : "进行中"], ["done", en ? "Completed" : "已完成"]].map(([key, label]) =>
                <button type="button" key={key} aria-pressed={status === key} onClick={() => setStatus(key!)}>{label}</button>)}
            </div>
            {!!tags.length && <div className={formStyles["filter-tags"]}>
              <button type="button" aria-pressed={!tag} onClick={() => setTag("")}>{en ? "All tags" : "全部标签"}</button>
              {tags.map(item => <button type="button" key={item} aria-pressed={tag === item} onClick={() => setTag(item)}>#{item}</button>)}
            </div>}
            {filtered && <button className={formStyles["clear-filters"]} type="button"
              onClick={() => { clearFilters(); searchInput.current?.focus(); }}>{en ? "Clear filters" : "清除筛选"}</button>}
            <span className={formStyles.results} role="status">{groupResultLabel(en, visible.length, filtered)}</span>
          </div>}
          <ul className={styles.grid}>
            {visible.map(group => <AidtGroupCard key={group.id}
              group={group} projectName={projectName} membersById={membersById} en={en} onTag={setTag}
              mine={group === myGroup} createdByMe={group.creatorId === userId} saving={saving}
              href={url + "?group=" + encodeURIComponent(group.id) + (target ? "&start=" + target : "")}
              onJoin={!myGroup && !readOnly ? () => void save("join", group.id, {}) : undefined}
              onEdit={canEdit(group) ? () => { setError(""); setEditor(group); } : undefined}
            />)}
          </ul>
        </>}
      <Dialog open={!!editor} onOpenChange={open => { if (!open && !saving) closeEditor(); }}>
        <AidtFormDialogContent group narrow={!existing && !canAssign} hideClose={saving}
          title={existing ? en ? "Edit group" : "编辑小组" : en ? "New group" : "新建小组"} description={projectName}>
          <AidtGroupForm key={existing?.id ?? "new"} existing={existing} projectTags={projectTags}
            en={en} owner={owner} userId={userId} projectId={projectId} groups={groups} canAssign={canAssign}
            saving={saving} membersById={membersById} onProjectMembersChange={onProjectMembersChange}
            onCancel={closeEditor} onSave={body => void save(existing ? "edit" : "create", existing?.id ?? "", body)}>
            {error && <div role="alert" className={`${styles.notice} ${formStyles.feedback}`}>{error}
              <button type="button" className={styles.secondary} onClick={() => { closeEditor(); clearFilters(); (onRefreshProject ?? reload)(); }}>{en ? "Refresh list" : "刷新列表"}</button>
            </div>}
          </AidtGroupForm>
        </AidtFormDialogContent>
      </Dialog>
    </main>
  </section>;
}

"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Layers, Plus, UsersRound } from "lucide-react";
import { operations, type AidtGroupSummary } from "@repo/contracts/aidt-groups";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { QuickLanguageToggle } from "@/components/shell/language-switcher";
import { apiRequest, ApiError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import { listNonWorkshopMembers, type NonWorkshopMemberEntry } from "@/lib/live-project-collaborators";
import { aidtHref } from "../lib/project-aidt";
import { AidtGroupCard } from "./aidt-group-card";
import { AidtProjectMembers } from "./aidt-project-members";
import { AidtStudioFrame } from "./aidt-studio-frame";
import { AidtSheetBrand } from "./aidt-sheet-brand";
import styles from "./aidt-projects.module.css";

type Props = {
  projectId: string;
  projectName: string;
  courseTags?: readonly string[];
  orgId: string;
  userId: string;
  sessionToken: string;
  owner: boolean;
  readOnly: boolean;
  hasGroupEngine?: boolean;
};

type Directory = {
  groups: AidtGroupSummary[];
  members: NonWorkshopMemberEntry[];
};

export function AidtProjectGroups({ projectId, projectName, courseTags = [], orgId, userId, sessionToken, owner, readOnly, hasGroupEngine }: Props) {
  const { locale } = useI18n();
  const en = locale === "en";
  const search = useSearchParams();
  const groupId = search.get("group");
  const start = search.get("start") ?? "";
  const target = /^(?:[1-7]|review)$/.test(start) ? start : "";
  const membersTab = search.get("members") === "1";
  const url = aidtHref(projectId);
  const listPath = operations.list.path.replace(":projectId", encodeURIComponent(projectId));
  const [directory, setDirectory] = React.useState<Directory>();
  const [failed, setFailed] = React.useState(false);
  const [revision, reload] = React.useReducer((value: number) => value + 1, 0);
  const [dialog, edit] = React.useState<AidtGroupSummary | "new" | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const canManage = owner && !readOnly;

  React.useEffect(() => {
    const abort = new AbortController();
    setFailed(false);
    setDirectory(undefined);
    setError("");
    if (membersTab) return;
    void Promise.all([
      apiRequest<unknown>(listPath, { sessionToken, signal: abort.signal }),
      listNonWorkshopMembers(projectId),
    ]).then(([data, { members }]) => {
      if (!abort.signal.aborted) setDirectory({ ...operations.list.out.parse(data), members });
    }).catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [projectId, listPath, sessionToken, revision, membersTab, groupId]);

  const groups = directory?.groups ?? [];
  const myGroup = groups.find(g => g.memberIds.includes(userId));
  const selected = groups.find(g => g.id === groupId);
  const assigned = new Map(groups.flatMap(group => group.memberIds.map(id => [id, group] as const)));
  const names = new Map(directory?.members.map(m => [m.userId, m.displayName || m.userId]));

  async function save(kind: "join" | "members" | "create", id: string, body: unknown) {
    if (saving || readOnly) return;
    setSaving(true);
    setError("");
    try {
      const op = operations[kind];
      const path = op.path.replace(":projectId", encodeURIComponent(projectId)).replace(":groupId", encodeURIComponent(id));
      const { group } = op.out.parse(await apiRequest<unknown>(path, { method: op.method, body, sessionToken }));
      setDirectory(prev => prev && ({
        members: prev.members,
        groups: kind === "create" ? [group, ...prev.groups] : prev.groups.map(g => g.id === group.id ? group : g),
      }));
      edit(null);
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
      <QuickLanguageToggle testId="aidt-project-language-toggle" />
    </header>
    <main className={styles.content}>
      <div className={styles.hero}>
        <div>
          <p className={styles.kicker}>AIDT · {en ? "Project" : "项目"}</p>
          <h1>{projectName}</h1>
        </div>
      </div>
      <nav className={styles.tabs} aria-label={en ? "Project" : "项目"}>
        <Link href={url} aria-current={!membersTab ? "page" : undefined}><Layers size={17} />{en ? "Groups" : "项目小组"}</Link>
        <Link href={url + "?members=1"} aria-current={membersTab ? "page" : undefined}><UsersRound size={17} />{en ? "Project members" : "项目成员"}</Link>
      </nav>
      {membersTab ? <AidtProjectMembers projectId={projectId} orgId={orgId} canManage={canManage} onChanged={reload} />
        : failed ? <div role="alert" className={styles.notice}>
          {en ? "Could not load groups." : "暂时无法加载小组。"}
          <button className={styles.secondary} onClick={reload}>{en ? "Retry" : "重试"}</button>
        </div>
        : !directory ? <p role="status">{en ? "Loading groups…" : "正在加载小组…"}</p>
        : <>
          {groupId && <p role="alert" className={styles.notice}>{en ? "This group is unavailable. Check your membership." : "无法打开该小组，请确认小组和成员身份。"}</p>}
          <div className={styles.hero}>
            <div>
              <h2>{en ? `${groups.length} groups` : `共 ${groups.length} 个小组`}</h2>
              <p>{readOnly ? (en ? "Read only" : "当前项目只读") :
                en ? "Each group completes six design steps and confirms its report in step seven. Materials and progress are saved separately." : "各组独立完成六个设计步骤，在第七步确认报告。资料和进度按组保存。"}</p>
            </div>
            {!readOnly && (owner || !myGroup) && <button className={styles.primary} disabled={saving} onClick={() => { setError(""); edit("new"); }}>
              <Plus size={17} />{en ? "New group" : "新建小组"}
            </button>}
          </div>
          {!groups.length && <div className={styles.empty}>
            <Layers size={32} />
            <h2>{en ? "No groups yet" : "项目里还没有小组"}</h2>
            {!readOnly && <p>{en ? "Create a group to start a workshop." : "新建小组后就可以进入 AIDT 工作坊。"}</p>}
            {canManage && <Link href={url + "?members=1"} className={styles.secondary}><UsersRound size={16} />{en ? "Invite project members" : "邀请项目成员"}</Link>}
          </div>}
          {error && !dialog && <div role="alert" className={styles.notice}>{error}<button onClick={reload}>{en ? "Refresh" : "刷新"}</button></div>}
          <ul className={styles.grid}>
            {groups.map(group => <AidtGroupCard key={group.id}
              group={group} projectName={projectName} courseTags={courseTags} en={en} names={names}
              mine={group === myGroup} saving={saving}
              href={url + "?group=" + encodeURIComponent(group.id) + (target ? "&start=" + target : "")}
              onJoin={!myGroup && !readOnly ? () => void save("join", group.id, {}) : undefined}
              onAssign={canManage ? () => { setError(""); edit(group); } : undefined}
            />)}
          </ul>
          <Link className={styles.archive} href={url + "?view=overview"}>
            {en ? "Previous project workspace" : "旧版项目资料"} <ArrowRight size={15} />
          </Link>
        </>}
      <Dialog open={!!dialog} onOpenChange={open => { if (!open && !saving) { edit(null); setError(""); } }}>
        {dialog && <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-2xl">
          <DialogTitle>{dialog === "new" ? (en ? "New group" : "新建小组") : dialog.name}</DialogTitle>
          <DialogDescription>{owner
            ? (en ? "Each project member can belong to one group. You can assign members later." : "每位项目成员可加入一个小组，也可以稍后再分配组员。")
            : (en ? "You will join this group automatically." : "创建后你会自动加入该小组。")}</DialogDescription>
          <form className={styles.form} onSubmit={e => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const memberIds = form.getAll("member");
            if (dialog === "new") void save("create", "", { name: String(form.get("name")).trim(), ...(owner ? { memberIds } : {}) });
            else void save("members", dialog.id, { memberIds, previousMemberIds: dialog.memberIds, revision: dialog.revision });
          }}>
            {dialog === "new" && <label>{en ? "Group name" : "小组名称"}
              <Input name="name" required pattern=".*\S.*" maxLength={120} autoFocus placeholder={en ? "e.g. Design team" : "例如，创新实验小组"} />
            </label>}
            {owner && <fieldset>
              <legend>{en ? "Project members" : "项目成员"}</legend>
              {directory?.members.map(member => {
                const other = assigned.get(member.userId);
                const unavailable = other && other !== dialog;
                return <label key={member.userId}>
                  <input type="checkbox" name="member" value={member.userId} disabled={!!unavailable} defaultChecked={other === dialog} />
                  {member.displayName || member.userId}
                  {unavailable && <small>{other.name}</small>}
                </label>;
              })}
            </fieldset>}
            {error && <div role="alert" className={styles.notice}>{error}
              <button type="button" className={styles.secondary} onClick={() => { edit(null); reload(); }}>{en ? "Refresh list" : "刷新列表"}</button>
            </div>}
            <div className={styles.actions}>
              <button className={styles.secondary} disabled={saving} type="button" onClick={() => { edit(null); setError(""); }}>{en ? "Cancel" : "取消"}</button>
              <button className={styles.primary} disabled={saving} type="submit">{en ? "Save" : "保存"}</button>
            </div>
          </form>
        </DialogContent>}
      </Dialog>
    </main>
  </section>;
}

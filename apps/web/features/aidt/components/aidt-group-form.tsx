"use client";

import * as React from "react";
import type { AidtGroupSummary } from "@repo/contracts/aidt-groups";
import { operations } from "@repo/contracts/aidt-groups";
import { Input } from "@/components/ui/input";
import { listNonWorkshopMembers, type NonWorkshopMemberEntry } from "@/lib/live-project-collaborators";
import { AidtCoverPicker } from "./aidt-cover-picker";
import styles from "./aidt-projects.module.css";

type Props = {
  en: boolean;
  projectId: string;
  canAssign: boolean;
  owner: boolean;
  userId: string;
  groups: readonly AidtGroupSummary[];
  saving: boolean;
  onSave: (body: unknown) => void;
  onCancel: () => void;
  children: React.ReactNode;
};

function GroupRoster({ projectId, groups, en, owner, userId }: Pick<Props, "projectId" | "groups" | "en" | "owner" | "userId">) {
  const [members, setMembers] = React.useState<NonWorkshopMemberEntry[] | null>();
  const [version, retry] = React.useReducer((v: number) => v + 1, 0);
  React.useEffect(() => {
    let current = true;
    setMembers(undefined);
    void listNonWorkshopMembers(projectId).then(result => {
      if (current) setMembers(result.members);
    }).catch(() => { if (current) setMembers(null); });
    return () => { current = false; };
  }, [projectId, version]);
  const assigned = new Set(groups.flatMap(group => group.memberIds));
  const available = members?.filter(member => !assigned.has(member.userId) && (
    owner || member.userId === userId || (member.role === "collaborator" && !("aidtAdmin" in member && member.aidtAdmin === true))
  ));
  return <fieldset className="rounded-xl border border-border px-3 py-2">
    <legend>{en ? "Unassigned project members" : "未分组的项目成员"}</legend>
    {members === null ? <button type="button" className={styles.secondary} onClick={retry}>
      {en ? "Could not load members. Retry" : "名单加载失败，重新加载"}
    </button> : !available ? <p role="status">{en ? "Loading…" : "加载中…"}</p>
      : !available.length ? <small>{en ? "No unassigned members" : "没有未分组的成员"}</small>
      : available.map(member => <label key={member.userId}>
        <input type="checkbox" name="memberIds" value={member.userId} />
        {member.displayName || member.userId}
      </label>)}
  </fieldset>;
}

export function AidtGroupForm({ en, projectId, groups, canAssign, owner, userId, saving, onSave, onCancel, children }: Props) {
  const [name, setName] = React.useState("");
  const [cover, setCover] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [invalid, setInvalid] = React.useState(false);
  return <form className={styles.form} onSubmit={event => {
    event.preventDefault();
    if (busy || saving) return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const tags = [...new Set(value("tags").split(/[，,、\s]+/u).map(tag => tag.replace(/^#/, "")).filter(Boolean))];
    const input = operations.create.in.safeParse({
      name,
      ...Object.fromEntries(["description", "task", "scenario"].filter(key => value(key)).map(key => [key, value(key)])),
      ...(tags.length ? { tags } : {}),
      ...(cover ? { cover } : {}),
      ...(canAssign ? { memberIds: data.getAll("memberIds") } : {}),
    });
    setInvalid(!input.success);
    if (input.success) onSave(input.data);
  }}>
    <label>{en ? "Group name" : "小组名称"}
      <Input required value={name} onChange={e => setName(e.target.value)} maxLength={120} autoFocus
        placeholder={en ? "e.g. Design team" : "例如，创新实验小组"} />
    </label>
    <AidtCoverPicker name={name.trim()} value={cover} onChange={setCover} disabled={saving} onBusy={setBusy} en={en} />
    <label>{en ? "Description" : "小组描述"}<Input name="description" maxLength={500} /></label>
    <label>{en ? "Task" : "小组任务"}<Input name="task" maxLength={500} /></label>
    <label>{en ? "Scenario" : "负责场景"}<Input name="scenario" maxLength={500} /></label>
    <label>{en ? "Tags" : "标签"}<Input name="tags" placeholder={en ? "Separate with commas or spaces" : "用逗号或空格分隔"} /></label>
    {canAssign && <GroupRoster owner={owner} userId={userId} projectId={projectId} groups={groups} en={en} />}
    {invalid && <p role="alert">{en ? "Check the name and select up to 10 tags of 32 characters each." : "请检查名称和标签，标签最多 10 个，每个不超过 32 字。"}</p>}
    {children}
    <div className={styles.actions}>
      <button className={styles.secondary} disabled={saving} type="button" onClick={onCancel}>{en ? "Cancel" : "取消"}</button>
      <button className={styles.primary} disabled={saving || busy || !name.trim()} type="submit">{en ? "Save" : "保存"}</button>
    </div>
  </form>;
}

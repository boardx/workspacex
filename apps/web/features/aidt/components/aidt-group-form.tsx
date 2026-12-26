"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { AIDT_GROUP_MEMBER_LIMIT, operations, type AidtGroupSummary } from "@repo/contracts/aidt-groups";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listNonWorkshopMembers, type NonWorkshopMemberEntry } from "@/lib/live-project-collaborators";
import { groupMemberName } from "../lib/aidt-group-member-name";
import { AidtCoverPicker } from "./aidt-cover-picker";
import styles from "./aidt-group-form.module.css";

type Props = {
  en: boolean;
  projectId: string;
  canAssign: boolean;
  owner: boolean;
  userId: string;
  groups: readonly AidtGroupSummary[];
  saving: boolean;
  onProjectMembersChange?: (members: readonly NonWorkshopMemberEntry[]) => void;
  onSave: (body: unknown) => void;
  onCancel: () => void;
  children: React.ReactNode;
};

type RosterProps = Pick<Props, "projectId" | "groups" | "en" | "owner" | "userId" | "saving" | "onProjectMembersChange"> & {
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
};

function GroupRoster({ projectId, groups, en, owner, userId, selected, onToggle, saving, onProjectMembersChange }: RosterProps) {
  const [members, setMembers] = React.useState<NonWorkshopMemberEntry[] | null>();
  const [query, setQuery] = React.useState("");
  const [version, retry] = React.useReducer((v: number) => v + 1, 0);
  React.useEffect(() => {
    let current = true;
    setMembers(undefined);
    void listNonWorkshopMembers(projectId).then(result => {
      if (!current) return;
      setMembers(result.members);
      onProjectMembersChange?.(result.members);
    }).catch(() => { if (current) setMembers(null); });
    return () => { current = false; };
  }, [projectId, version, onProjectMembersChange]);

  const assigned = new Set(groups.flatMap(group => group.memberIds));
  const available = members?.filter(member => !assigned.has(member.userId) && (
    owner || member.userId === userId || (member.role === "collaborator" && !member.aidtAdmin)
  ));
  const term = query.trim().toLowerCase();
  const visible = available?.filter(m => groupMemberName(m, en).toLowerCase().includes(term));
  const label = en ? "Group members" : "小组成员";
  const search = en ? "Search by name" : "搜索成员姓名";
  const full = selected.size >= AIDT_GROUP_MEMBER_LIMIT;

  return <fieldset className={styles.roster} aria-label={label}>
    <div className={styles.directory}>
      <div className={styles.legend}>
        {label}
        <span className={styles.count} aria-live="polite">{en ? `${selected.size} selected` : `已选 ${selected.size} 人`}</span>
      </div>
      {members === null ? <Button type="button" variant="outline" onClick={retry}>
        {en ? "Could not load members. Retry" : "名单加载失败，点击重试"}
      </Button> : !available ? <p role="status" className={styles.hint}>{en ? "Loading…" : "加载中…"}</p>
        : !available.length ? <p className={styles.hint}>{en ? "No unassigned members" : "没有未分组的成员"}</p>
        : <>
          <div className={styles.search}>
            <Search size={16} aria-hidden />
            <Input type="search" aria-label={search} placeholder={search} value={query} onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} />
          </div>
          <div className={styles.people}>
            {!visible?.length && <p role="status" className={styles.empty}>{en ? "No matching members" : "没有匹配的成员"}</p>}
            {visible?.map(member => {
              const name = groupMemberName(member, en);
              const checked = selected.has(member.userId);
              return <label key={member.userId} className={styles.person}>
                <Avatar initials={Array.from(name)[0]!} />
                <span className={styles.username} title={name}>{name}</span>
                {member.userId === userId && <small>{en ? "You" : "我"}</small>}
                <input type="checkbox" aria-label={name} checked={checked} disabled={saving || (!checked && full)}
                  onChange={() => onToggle(member.userId)} />
              </label>;
            })}
          </div>
        </>}
      <p className={styles.hint}>{full
        ? en ? "Group member limit reached." : "已达到小组人数上限。"
        : en ? "You can also assign members later in Project members." : "可稍后在「项目成员」中分配组员。"}</p>
    </div>
  </fieldset>;
}

export function AidtGroupForm(props: Props) {
  const { en, canAssign, saving, onSave, onCancel, children } = props;
  const [name, setName] = React.useState("");
  const [cover, setCover] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [invalid, setInvalid] = React.useState(false);
  const [selected, setSelected] = React.useState(new Set<string>());

  function toggle(id: string) {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || saving) return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const tags = [...new Set(value("tags").split(/[，,、\s]+/u).map(tag => tag.replace(/^#+/, "")).filter(Boolean))];
    const input = operations.create.in.safeParse({
      name,
      ...Object.fromEntries(["description", "task", "scenario"].filter(key => value(key)).map(key => [key, value(key)])),
      ...(tags.length ? { tags } : {}),
      ...(cover ? { cover } : {}),
      ...(canAssign ? { memberIds: [...selected] } : {}),
    });
    setInvalid(!input.success);
    if (input.success) onSave(input.data);
  }

  return <form className={styles.form} onSubmit={submit}>
    <div className={styles.content} data-assign={canAssign}>
      <label className={`${styles.name} ${styles.field}`}>
        <span>{en ? "Group name" : "小组名称"}</span>
        <Input required value={name} disabled={saving} onChange={e => setName(e.target.value)} maxLength={120} autoFocus
          placeholder={en ? "e.g. Community research" : "例如，社区调研组"} />
      </label>
      {canAssign && <GroupRoster {...props} selected={selected} onToggle={toggle} />}
      <div className={styles.details}>
        {!canAssign && <p className={styles.hint}>{en ? "You’ll join this group automatically." : "创建后你会自动加入该小组。"}</p>}
        <AidtCoverPicker compact name={name.trim()} value={cover} onChange={setCover} disabled={saving} onBusy={setBusy} en={en} />
        <label className={styles.field}>{en ? "Description" : "小组描述"}
          <textarea name="description" rows={2} maxLength={500} disabled={saving}
            placeholder={en ? "What will this group work on?" : "简单介绍小组的目标和分工"} />
        </label>
        <div className={styles.pair}>
          <label className={styles.field}>{en ? "Task" : "小组任务"}
            <Input name="task" maxLength={500} disabled={saving} placeholder={en ? "e.g. Interview residents" : "例如，访谈社区居民"} />
          </label>
          <label className={styles.field}>{en ? "Scenario" : "负责场景"}
            <Input name="scenario" maxLength={500} disabled={saving} placeholder={en ? "e.g. Course enrollment" : "例如，社区课程报名"} />
          </label>
        </div>
        <label className={styles.field}>{en ? "Tags" : "标签"}
          <Input name="tags" disabled={saving} aria-invalid={invalid} onChange={() => setInvalid(false)}
            placeholder={en ? "Optional, separate with commas or spaces" : "选填，用逗号或空格分隔"} />
        </label>
      </div>
    </div>
    {invalid && <p role="alert" className={styles.error}>{en ? "Use up to 10 tags of 32 characters each." : "标签最多 10 个，每个不超过 32 字。"}</p>}
    {children}
    <footer className={styles.footer}>
      <Button variant="outline" disabled={saving} type="button" onClick={onCancel}>{en ? "Cancel" : "取消"}</Button>
      <Button variant="primary" className={styles.submit} disabled={saving || busy || !name.trim()} type="submit">
        {saving ? (en ? "Creating…" : "正在创建…") : (en ? "Create group" : "创建小组")}
      </Button>
    </footer>
  </form>;
}

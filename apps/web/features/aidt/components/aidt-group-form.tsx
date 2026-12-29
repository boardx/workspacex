"use client";

import * as React from "react";
import { Search, X } from "lucide-react";
import { AIDT_GROUP_MEMBER_LIMIT, AidtGroupDetails, operations, type AidtGroupSummary } from "@repo/contracts/aidt-groups";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { translate } from "@/lib/i18n/messages";
import { listNonWorkshopMembers, type NonWorkshopMemberEntry } from "@/lib/live-project-collaborators";
import { groupMemberName } from "../lib/aidt-group-member-name";
import { AidtCoverPicker } from "./aidt-cover-picker";
import styles from "./aidt-group-form.module.css";

type Props = {
  en: boolean;
  projectId: string;
  projectTags?: readonly string[];
  existing?: AidtGroupSummary;
  membersById?: ReadonlyMap<string, NonWorkshopMemberEntry>;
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

type RosterProps = Pick<Props, "projectId" | "existing" | "groups" | "en" | "owner" | "userId" | "saving" | "onProjectMembersChange" | "canAssign" | "membersById"> & {
  selected: ReadonlySet<string>;
  onToggle: (ids: string[], checked: boolean) => void;
};

function GroupRoster({ projectId, existing, groups, en, owner, userId, selected, onToggle, saving,
  canAssign, membersById, onProjectMembersChange }: RosterProps) {
  const [members, setMembers] = React.useState<NonWorkshopMemberEntry[] | null>();
  const [query, setQuery] = React.useState("");
  const [version, retry] = React.useReducer((v: number) => v + 1, 0);
  React.useEffect(() => {
    if (!canAssign) return;
    let current = true;
    setMembers(undefined);
    void listNonWorkshopMembers(projectId).then(result => {
      if (!current) return;
      setMembers(result.members);
      onProjectMembersChange?.(result.members);
    }).catch(() => { if (current) setMembers(null); });
    return () => { current = false; };
  }, [canAssign, projectId, version, onProjectMembersChange]);

  const assigned = new Map(groups.filter(g => g.id !== existing?.id).flatMap(g => g.memberIds.map(id => [id, g.name] as const)));
  const term = query.trim().toLowerCase();
  // Profile-only editors see the same people as the group card, including unnamed members.
  const roster = canAssign ? members?.map(member => ({ id: member.userId, member }))
    : existing?.memberIds.map(id => ({ id, member: membersById?.get(id) }));
  const full = selected.size >= AIDT_GROUP_MEMBER_LIMIT;
  // Single and bulk selection must respect the same locked rows. Delegates
  // may self-assign on creation but cannot change their own membership later.
  const visible = (roster ?? []).filter(({ member }) => groupMemberName(member, en).toLowerCase().includes(term))
    .map(({ id, member }) => {
      const checked = selected.has(id);
      const self = id === userId;
      const protectedRole = canAssign && !owner && (member?.role !== "collaborator" || member.aidtAdmin) && (existing || !self);
      const reason = assigned.get(id) || (protectedRole ? (en ? "Founder only" : "仅创始人可调整")
        : !owner && existing && self ? (en ? "You" : "我") : "");
      const disabled = !canAssign || saving || !!reason || (!checked && full);
      return { id, name: groupMemberName(member, en), checked, self, reason, disabled };
    });
  const available = visible.filter(row => !row.disabled);
  const additions = available.filter(row => !row.checked).length;
  const deselect = available.length > 0 && additions === 0;
  const overLimit = selected.size + additions > AIDT_GROUP_MEMBER_LIMIT;
  const creatorCandidates = canAssign && owner && existing?.creatorId === null
    ? members?.filter(m => existing.memberIds.includes(m.userId) && selected.has(m.userId)) : undefined;
  const label = en ? "Group members" : "小组成员";
  const search = en ? "Search by name" : "搜索成员姓名";

  return <fieldset className={styles.roster} aria-label={label}>
    <div className={styles.directory}>
      <div className={styles.legend}>
        {label}
        {roster && <span className={styles.count} aria-live="polite">{selected.size} / {roster.length}</span>}
      </div>
      {!!creatorCandidates?.length && <div>
        <label className={styles.field}>
          {en ? "Group creator" : "小组创建人"}
          <select name="assignCreatorId" defaultValue="" disabled={saving} className="px-2">
            <option value="">{en ? "Unassigned" : "暂不指定"}</option>
            {creatorCandidates.map(m => <option key={m.userId} value={m.userId}>{groupMemberName(m, en)}</option>)}
          </select>
        </label>
        <p className={styles.hint}>{en ? "Choose once. The creator can edit this group and manage its members."
          : "仅可指定一次。创建人可编辑本组资料和管理组员。"}</p>
      </div>}
      {canAssign && members === null ? <Button type="button" variant="outline" onClick={retry}>
        {en ? "Could not load members. Retry" : "名单加载失败，点击重试"}
      </Button> : !roster ? <p role="status" className={styles.hint}>{en ? "Loading…" : "加载中…"}</p>
        : !roster.length ? <p className={styles.hint}>{en ? "Add project members before assigning groups." : "请先在「项目成员」中添加成员。"}</p>
        : <>
          <div className={styles.search}>
            <Search size={16} aria-hidden />
            <Input type="search" aria-label={search} placeholder={search} value={query} onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} />
          </div>
          {canAssign && roster.length > 1 && <button type="button" className={styles["select-shown"]}
            disabled={!available.length || overLimit} onClick={() => onToggle(available.map(row => row.id), !deselect)}>
            {deselect ? en ? "Deselect shown" : "取消选中所示成员" : en ? "Select shown" : "全选所示成员"}
          </button>}
          <div className={styles.people}>
            {!visible.length && <p role="status" className={styles.empty}>{en ? "No matching members" : "没有匹配的成员"}</p>}
            {visible.map(({ id, name, checked, self, reason, disabled }) =>
              <label key={id} className={styles.person}>
                <Avatar initials={Array.from(name)[0]!} />
                <span className={styles.username} title={name}>{name}</span>
                {reason ? <small title={reason}>{reason}</small> : self && <small>{en ? "You" : "我"}</small>}
                <input type="checkbox" aria-label={name} checked={checked} disabled={disabled}
                  onChange={event => onToggle([id], event.target.checked)} />
              </label>)}
          </div>
        </>}
      {!canAssign ? <p className={styles.hint}>{en ? "Only the group creator or project managers can change membership."
        : "小组创建人或项目管理者可以调整组员。"}</p> : !!members?.length && <p className={styles.hint}>
        {full && (en ? "Group member limit reached. " : "已达到小组人数上限。")}
        {overLimit && (en ? "Narrow the search to stay within the group limit. " : "全选会超出人数上限，请缩小搜索范围。")}
        {selected.size
          ? translate(en ? "en" : "zh-CN", "aidtHost.members.groupInvitation.guide")
          : existing ? (en ? "You can add members later by editing this group." : "可稍后通过「编辑小组」添加组员。")
          : en ? "You can also assign members later in Project members." : "可稍后在「项目成员」中分配组员。"}
      </p>}
    </div>
  </fieldset>;
}

const separator = /[,，、;；\r\n\t]/u;
function mergedTags(tags: readonly string[], draft: string) {
  const added = draft.split(separator).map(tag => tag.trim().replace(/^#+/, "").trim()).filter(Boolean);
  return [...new Set([...tags, ...added])];
}

export function AidtGroupForm(props: Props) {
  const { en, existing, canAssign, saving, onSave, onCancel, children } = props;
  const [name, setName] = React.useState(existing?.name ?? "");
  const [cover, setCover] = React.useState(existing?.cover ?? "");
  const [busy, setBusy] = React.useState(false);
  const [invalid, setInvalid] = React.useState(false);
  const [selected, setSelected] = React.useState(new Set(existing?.memberIds));
  const [tags, setTags] = React.useState(existing?.tags ?? []);
  const [draft, setDraft] = React.useState("");
  const suggestions = [...new Set([...(props.projectTags ?? []), ...props.groups.flatMap(g => g.tags ?? [])])].slice(0, 8);
  const tagId = React.useId();
  const alreadyGrouped = props.groups.some(group => group.memberIds.includes(props.userId));

  function toggle(ids: string[], checked: boolean) {
    setSelected(current => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next.size > AIDT_GROUP_MEMBER_LIMIT ? current : next;
    });
  }

  function commitTags(text = draft) {
    const next = mergedTags(tags, text);
    const valid = AidtGroupDetails.shape.tags.safeParse(next).success;
    setInvalid(!valid);
    if (valid) {
      setTags(next);
      setDraft("");
    } else setDraft(text);
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || saving || !name.trim()) return;
    const data = new FormData(event.currentTarget);
    const description = String(data.get("description") ?? "").trim();
    const assignCreatorId = data.get("assignCreatorId");
    const finalTags = mergedTags(tags, draft);
    const input = (existing ? operations.edit : operations.create).in.safeParse({
      name,
      ...(description ? { description } : {}),
      // Editing replaces the details, so keep values from older groups.
      ...(existing?.task ? { task: existing.task } : {}),
      ...(existing?.scenario ? { scenario: existing.scenario } : {}),
      ...(finalTags.length || existing ? { tags: finalTags } : {}),
      ...(cover ? { cover } : {}),
      ...(canAssign ? { memberIds: [...selected] } : existing ? { memberIds: existing.memberIds } : {}),
      ...(assignCreatorId ? { assignCreatorId } : {}),
      ...(existing ? { revision: existing.revision, previousMemberIds: existing.memberIds } : {}),
    });
    setInvalid(!input.success);
    if (input.success) onSave(input.data);
  }

  return <form className={styles.form} onSubmit={submit}>
    <div className={styles.content} data-roster={canAssign || !!existing}>
      <label className={`${styles.name} ${styles.field}`}>
        <span>{en ? "Group name" : "小组名称"}</span>
        <Input required value={name} disabled={saving} onChange={e => setName(e.target.value)} maxLength={120} autoFocus
          placeholder={en ? "e.g. Group 1" : "例如，第 1 组"} />
      </label>
      <div className={styles.details}>
        {!canAssign && !existing && <p className={styles.hint}>{alreadyGrouped
          ? en ? "You’ll manage this group and stay in your current group." : "你将成为新小组的创建人，可管理新组，原有分组不变。"
          : en ? "You’ll join this group automatically as its creator." : "创建后你会自动加入该小组，并成为小组创建人。"}</p>}
        <AidtCoverPicker variant="group" name={name.trim()} value={cover} tags={mergedTags(tags, draft)}
          onChange={setCover} disabled={saving} onBusy={setBusy} en={en} />
        <div className={styles.field}>
          <label htmlFor={tagId}>{en ? "Tags" : "标签"}</label>
          <div className={styles.tags}>
            {tags.map(tag => <button type="button" key={tag} aria-label={(en ? "Remove " : "移除") + tag} disabled={saving}
              onClick={() => { setTags(tags.filter(t => t !== tag)); setInvalid(false); }}>#{tag}<X size={13} aria-hidden /></button>)}
            <input id={tagId} disabled={saving} aria-invalid={invalid} value={draft}
              placeholder={en ? "Type a tag and press Enter" : "输入标签后回车"}
              onChange={e => { setDraft(e.target.value); setInvalid(false); }} onBlur={() => { if (draft) commitTags(); }}
              onPaste={e => {
                const pasted = e.clipboardData.getData("text/plain");
                if (!separator.test(pasted)) return;
                e.preventDefault();
                const input = e.currentTarget;
                commitTags(draft.slice(0, input.selectionStart ?? 0) + pasted + draft.slice(input.selectionEnd ?? draft.length));
              }}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter" || separator.test(e.key)) { e.preventDefault(); commitTags(); }
                else if (e.key === "Backspace" && !draft) setTags(tags.slice(0, -1));
              }} />
          </div>
          {invalid && <p role="alert" className={styles.error}>{en ? "Use up to 10 tags of 32 characters each." : "标签最多 10 个，每个不超过 32 字。"}</p>}
          {!!suggestions.length && <div className={styles.suggestions}>
            {suggestions.map(tag => <button type="button" key={tag} disabled={saving || tags.includes(tag)}
              onClick={() => commitTags(draft + "," + tag)}>#{tag}</button>)}
          </div>}
        </div>
        <label className={styles.field}>{en ? "Description" : "小组描述"}
          <textarea name="description" rows={2} maxLength={500} disabled={saving} defaultValue={existing?.description}
            placeholder={en ? "What will this group work on?" : "简单介绍小组的目标和分工"} />
        </label>
      </div>
      {(canAssign || existing) && <GroupRoster {...props} selected={selected} onToggle={toggle} />}
    </div>
    {children}
    <footer className={styles.footer}>
      <Button variant="outline" disabled={saving} type="button" onClick={onCancel}>{en ? "Cancel" : "取消"}</Button>
      <Button variant="primary" disabled={saving || busy || !name.trim()} type="submit">
        {existing ? (saving ? en ? "Saving…" : "正在保存…" : en ? "Save" : "保存")
          : saving ? (en ? "Creating…" : "正在创建…") : (en ? "Create group" : "创建小组")}
      </Button>
    </footer>
  </form>;
}

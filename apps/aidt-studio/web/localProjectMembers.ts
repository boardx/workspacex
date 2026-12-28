import { escHtml as esc } from './activity';
import { t } from './i18n';
import { founderSetup, projectAccess, roleActions, wireRoleChanges, type ProjectRoles, type RoleUpdate } from './localProjectRoles';
import { type LocalActor, renderOrganizationDirectory } from './localProjectDirectory';
import { chipField, rosterChoices, selectedMembers } from './localProjectEditor';
import { icon } from './localProjectIcons';
import './localProjectMembers.css';

interface Group {
  id: string;
  name: string;
  members: string[];
}

export interface MemberDraft {
  names: string[];
  contacts: string[];
  /** Only the opaque account key and chosen local name can be stored. */
  organizationNames?: Map<string, string>;
  text: string;
  pending?: Promise<void | string[]>;
}

interface Roster {
  draft: MemberDraft;
  members: string[];
  groups: Group[];
  contacts: string[];
  organization?: boolean;
  roles?: ProjectRoles;
  actor?: LocalActor;
  refresh: () => Promise<void>;
  update: (body: RoleUpdate | { members: string[]; memberKeys?: { name: string; key: string }[] } | { removeMember: string }) => Promise<void>;
  assign: (group: Group, members: string[]) => Promise<void>;
}

export function assignedElsewhere(groups: Group[], id?: string) {
  return new Map(groups.filter(g => g.id !== id).flatMap(g => g.members.map(name => [name, g.name] as const)));
}

function assignmentDialog({ groups, members, assign, roles, actor }: Roster) {
  const locked = projectAccess(roles, actor).locked(members);
  const dialog = document.createElement('dialog');
  dialog.className = 'lp-assign';
  dialog.setAttribute('aria-labelledby', 'lp-assign-title');
  dialog.innerHTML = `
    <h2 id="lp-assign-title">${t('分配组员', 'Assign groups')}</h2>
    <p>${t('每位项目成员可加入一个小组。', 'Each project member can belong to one group.')}</p>
    <form>
      ${groups.length ? `<label>${t('选择小组', 'Select group')}
        <select>${groups.map(g => `<option>${esc(g.name)}</option>`).join('')}</select>
      </label>
      <fieldset><legend>${t('项目成员', 'Project members')}</legend><div></div></fieldset>
      <p role="status"></p>` :
        `<p>${t('请先在「项目小组」中新建小组。', 'Create a group in Groups first.')}</p>`}
      <div role="alert"></div>
      <footer>
        <button type="button">${t('取消', 'Cancel')}</button>
        ${groups.length ? `<button type="submit" class="primary">${t('保存', 'Save')}</button>` : ''}
      </footer>
    </form>
    <section hidden>
      <p role="alert">${t('分组修改还没有保存，要放弃吗？', 'Discard unsaved group changes?')}</p>
      <footer>
        <button type="button" data-keep>${t('继续编辑', 'Keep editing')}</button>
        <button type="button" data-discard>${t('放弃修改', 'Discard changes')}</button>
      </footer>
    </section>`;
  const form = dialog.querySelector('form')!;
  const cancel = form.querySelector<HTMLButtonElement>('[type=button]')!;
  const select = form.querySelector('select');
  let saving = false;
  function close() {
    if (saving) return;
    dialog.close?.();
    dialog.remove();
  }
  const prompt = dialog.querySelector('section')!;
  const keep = prompt.querySelector<HTMLButtonElement>('[data-keep]')!;
  const discard = prompt.querySelector<HTMLButtonElement>('[data-discard]')!;
  let dirty = false;
  function leave(next: () => void) {
    if (saving) return;
    if (!dirty) return next();
    form.hidden = true;
    prompt.hidden = false;
    keep.focus();
    const restore = () => {
      prompt.hidden = true;
      form.hidden = false;
      select?.focus();
    };
    keep.onclick = restore;
    discard.onclick = () => { restore(); next(); };
  }
  cancel.onclick = () => leave(close);
  dialog.oncancel = e => {
    e.preventDefault();
    if (prompt.hidden) leave(close);
    else keep.click();
  };
  dialog.onkeydown = e => e.stopPropagation();
  if (select) {
    const fields = form.querySelector('fieldset')!;
    const save = form.querySelector<HTMLButtonElement>('[type=submit]')!;
    const error = form.querySelector<HTMLElement>('[role=alert]')!;
    const status = form.querySelector<HTMLElement>('[role=status]')!;
    let index = select.selectedIndex;
    function review() {
      const current = groups[index];
      const selected = new Set(selectedMembers(fields, members));
      const added = [...selected].filter(name => !current.members.includes(name));
      const removed = current.members.filter(name => !selected.has(name));
      dirty = !fields.disabled && !!(added.length || removed.length);
      save.disabled = !dirty;
      const separator = t('、', ', ');
      status.textContent = fields.disabled ? '' : [
        t(`已选 ${selected.size} 人`, `${selected.size} selected`),
        added.length && t(`加入：${added.join(separator)}`, `Adding: ${added.join(separator)}`),
        removed.length && t(`移出：${removed.join(separator)}`, `Removing: ${removed.join(separator)}`),
      ].filter(Boolean).join(' · ');
    }
    const showGroup = (target: number) => {
      index = select.selectedIndex = target;
      const current = groups[index];
      const stale = current.members.some(name => !members.includes(name));
      error.textContent = stale ? t('小组名单已更改，请刷新后重试。', 'Refresh the changed group roster and retry.') : '';
      fields.disabled = stale || !members.length;
      fields.querySelector('div')!.innerHTML = members.length
        ? rosterChoices(members, current.members, assignedElsewhere(groups, current.id), locked)
        : `<p>${t('请先添加项目成员。', 'Add project members first.')}</p>`;
      review();
    };
    fields.onchange = review;
    select.onchange = () => {
      const target = select.selectedIndex;
      select.selectedIndex = index;
      if (index !== target) leave(() => showGroup(target));
    };
    showGroup(index);
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving || save.disabled || form.hidden) return;
      const selected = selectedMembers(fields, members);
      error.textContent = '';
      saving = select.disabled = fields.disabled = save.disabled = cancel.disabled = true;
      try {
        await assign(groups[index], selected);
        saving = false;
        close();
      } catch (err) {
        error.textContent = (err as Error).message;
        saving = select.disabled = fields.disabled = cancel.disabled = false;
        review();
      }
    };
  } else form.onsubmit = e => e.preventDefault();
  document.body.appendChild(dialog);
  if (dialog.showModal) dialog.showModal();
  else dialog.open = true;
}

// Local roles affect this device only. No invitation or organization permission is granted.
export function renderLocalProjectMembers(content: HTMLElement, roster: Roster) {
  const { groups, draft, roles, actor } = roster;
  // Match the web roster without rewriting the order used by previousMembers.
  const members = roles ? [roles.founder, ...roster.members.filter(m => m !== roles.founder)] : roster.members;
  const access = projectAccess(roles, actor);
  const manage = access.manage && (!roster.organization || !actor || !!roles);
  const existing = new Set(members);
  const teams = members.map(name => groups.filter(group => group.members.includes(name)));
  const unassigned = teams.filter(list => !list.length).length;
  const candidates = roster.organization ? [] : [...new Set(roster.contacts)].filter(name => !existing.has(name));
  const organizationNames = roster.organization ? (draft.organizationNames ??= new Map<string, string>()) : undefined;
  organizationNames?.forEach((name, key) => { if (existing.has(name)) organizationNames.delete(key); });
  const lookup = t('搜索成员姓名或小组', 'Search members or groups');
  const search = t('搜索姓名或邮箱', 'Search by name or email');
  const manual = `<div class="pm-tags">
    <input id="pm-members" aria-label="${t('成员姓名', 'Member names')}" placeholder="${t('输入姓名后回车，或用逗号分隔', 'Press Enter or separate names with commas')}">
  </div><p id="member-pending" role="status"></p>`;
  const manualOpen = draft.text || draft.names.some(name => !existing.has(name));
  const showFilters = members.length > 6 || (unassigned > 0 && unassigned < members.length);
  content.innerHTML = `<fieldset class="lp-roster${manage ? '' : ' lp-readonly'}">
    <section class="lp-roster-card">
      <header>
        <h3>${t('项目成员', 'Project members')} (${members.length})</h3>
        <div class="lp-roster-actions">
          ${manage ? `<button type="button" data-assign>${t('分配组员', 'Assign groups')}</button>` : ''}
          <button type="button" data-refresh>${icon('refresh', 14)}${t('刷新', 'Refresh')}</button>
        </div>
      </header>
      ${!roles && actor ? '<div class="lp-founder"></div>' : ''}
      <div class="lp-member-tools" ${showFilters ? '' : 'hidden'}>
        <input type="text" role="searchbox" id="member-query" aria-label="${lookup}" placeholder="${lookup}">
        <button type="button" data-unassigned aria-pressed="false">${t('未分组', 'Unassigned')} (${unassigned})</button>
        <p role="status"></p>
      </div>
      <div role="alert"></div>
      <ul>${members.map((name, i) => {
        const groupNames = teams[i].map(g => g.name).join(t('、', ', '));
        return `<li class="lp-person">
          <span class="lp-avatar" aria-hidden="true">${esc(Array.from(name)[0])}</span>
          <div>${esc(name)}${groups.length ? `<small>${esc(groupNames || t('未分组', 'Unassigned'))}</small>` : ''}
            ${roles && access.owner && roster.organization && !Object.hasOwn(roles.accounts, name)
              ? `<button type="button" class="ghost" data-link-member="${i}" aria-label="${esc(t(`为${name}关联账号`, `Link account for ${name}`))}">${t('关联账号', 'Link account')}</button>` : ''}
          </div>
          ${roleActions(name, i, roles, access.owner)}
          ${manage && access.canRemove(name) ? `<button type="button" data-remove-person="${i}" aria-label="${esc(t(`移除 ${name}`, `Remove ${name}`))}">${t('移除', 'Remove')}</button>` : ''}
        </li>`;
      }).join('')}</ul>
      ${members.length ? '' : `<p>${t('还没有项目成员。', 'No project members yet.')}</p>`}
    </section>
    ${manage ? `<div>
      <form class="lp-roster-card">
        <h3>${icon('users', 18)}${roster.organization ? t('添加本组织成员', 'Add organization members') : t('添加项目成员', 'Add project members')}</h3>
        <p>${t('名单和角色仅保存在本机，不会发送邮件邀请或站内信。', 'Names and roles are saved on this device. No invitations or notifications are sent.')}</p>
        <div class="lp-receipt" role="status"></div>
        ${roster.organization ? `<div class="lp-directory"></div>
          <details class="lp-manual" ${manualOpen ? 'open' : ''}>
            <summary>${t('手动输入或粘贴姓名', 'Type or paste names')}</summary>
            ${manual}
          </details>` : manual}
        ${candidates.length ? `<label>${t('从本机项目中选择', 'Select from local projects')}
          <input type="search" aria-label="${search}" placeholder="${search}">
        </label>
        <div class="lp-contacts">
          ${rosterChoices(candidates, draft.contacts)}
          <p hidden>${t('没有匹配的成员', 'No matches')}</p>
        </div>` : ''}
        <div role="alert"></div>
        <button type="submit" class="primary" disabled></button>
      </form>
      <section class="lp-roster-card">
        <h3>${icon('link', 18)}${t('通过链接邀请', 'Invite by link')}</h3>
        <p>${t('本机项目不支持在线邀请。要通过链接邀请成员，请在网页版的组织项目中打开「项目成员」。', 'Local projects do not support online invitations. For invitation links, open Project members in an organization project on the web.')}</p>
      </section>
    </div>` : ''}
  </fieldset>`;
  const panel = content.querySelector('fieldset')!;
  const query = panel.querySelector<HTMLInputElement>('#member-query')!;
  const toggle = panel.querySelector<HTMLButtonElement>('[data-unassigned]')!;
  const summary = panel.querySelector<HTMLElement>('.lp-member-tools [role=status]')!;
  function filterMembers() {
    panel.querySelector('.lp-confirm')?.remove();
    const term = query.value.trim().toLowerCase();
    const onlyFree = toggle.getAttribute('aria-pressed') === 'true';
    let shown = 0;
    panel.querySelectorAll<HTMLElement>('.lp-person').forEach((row, i) => {
      const matches = members[i].toLowerCase().includes(term) || teams[i].some(g => g.name.toLowerCase().includes(term));
      row.hidden = !matches || (onlyFree && !!teams[i].length);
      if (!row.hidden) shown++;
    });
    summary.textContent = !term && !onlyFree ? '' : shown
      ? t(`显示 ${shown} / ${members.length} 人`, `Showing ${shown} / ${members.length} members`)
      : t('没有匹配的成员', 'No matching members');
  }
  query.oninput = filterMembers;
  toggle.onclick = () => {
    toggle.setAttribute('aria-pressed', String(toggle.getAttribute('aria-pressed') !== 'true'));
    filterMembers();
  };
  const form = panel.querySelector('form');
  const message = panel.querySelector<HTMLElement>('[role=alert]')!;
  const formError = form?.querySelector<HTMLElement>('[role=alert]') ?? message;
  const receipt = form?.querySelector<HTMLElement>('.lp-receipt');
  // The roster can be remounted while a request is in flight. Every new
  // panel for this project must stay locked and show the eventual error.
  async function watch(request: Promise<void | string[]>, error: HTMLElement) {
    panel.disabled = true;
    panel.setAttribute('aria-busy', 'true');
    try {
      const additions = await request;
      // Saving remounts the whole panel. Confirm only names in the new roster.
      if (additions && receipt) {
        receipt.replaceChildren(...additions.filter(name => existing.has(name)).map(name => {
          const row = document.createElement('div');
          row.textContent = t(`${name} · 已添加到本机项目`, `${name} · Added to this local project`);
          return row;
        }));
      }
    } catch (err) { error.textContent = (err as Error).message; }
    finally {
      if (draft.pending === request) delete draft.pending;
      panel.disabled = false;
      panel.removeAttribute('aria-busy');
    }
  }
  if (draft.pending) void watch(draft.pending, message);
  function run(action: () => Promise<void | string[]>, error = message) {
    if (panel.disabled || draft.pending) return;
    message.textContent = '';
    formError.textContent = '';
    if (receipt) receipt.textContent = '';
    draft.pending = action();
    void watch(draft.pending, error);
  }
  panel.querySelector<HTMLButtonElement>('[data-refresh]')!.onclick = () => run(roster.refresh);
  const save = (update: RoleUpdate) => run(() => roster.update(update));
  if (!roles && actor) founderSetup(panel.querySelector<HTMLElement>('.lp-founder')!, actor, members, save);
  if (!form) return;
  if (roles && access.owner) wireRoleChanges(panel, members, roles, !!roster.organization, save);
  const field = form.querySelector<HTMLInputElement>('#pm-members')!;
  const pending = form.querySelector<HTMLElement>('#member-pending')!;
  const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const selections = () => organizationNames ? [...organizationNames.values()] : selectedMembers(form, candidates);
  function preview(names: Set<string>, skipped = 0) {
    draft.names = [...names];
    draft.text = field.value;
    const selected = selections();
    if (!organizationNames) draft.contacts = selected;
    // Org choices need a distinct local name each. Never count them as silently skipped.
    const count = organizationNames ? names.size + selected.length : new Set([...names, ...selected]).size;
    const duplicates = skipped + names.size + selected.length - count;
    // Uncommitted input can contain several names. Only show the count once
    // the chip field has parsed them and skipped duplicates.
    submit.disabled = !count && !field.value.trim();
    submit.textContent = field.value.trim() ? t('添加成员', 'Add members')
      : t(`添加成员（${count}）`, `Add members (${count})`);
    pending.textContent = count || duplicates
      ? t(`待添加 ${count} 人`, `${count} to add`) +
        (duplicates ? t(` · 跳过 ${duplicates} 个重复姓名`, ` · Duplicates skipped: ${duplicates}`) : '')
      : t('支持粘贴表格，有「姓名」表头时只导入该列。', 'Paste a table with a Name header to import just that column.');
    formError.textContent = '';
  }
  field.value = draft.text;
  const chips = chipField(field, draft.names, false, preview, existing);
  field.addEventListener('input', () => preview(chips.values));
  form.querySelector('.lp-contacts')?.addEventListener('change', () => preview(chips.values));
  const filter = form.querySelector<HTMLInputElement>('input[type=search]');
  if (filter) filter.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) event.preventDefault();
  };
  if (filter) filter.oninput = () => {
    const term = filter.value.trim().toLowerCase();
    const rows = [...form.querySelectorAll<HTMLElement>('.lp-contacts label')];
    rows.forEach((row, i) => { row.hidden = !candidates[i].toLowerCase().includes(term); });
    form.querySelector<HTMLElement>('.lp-contacts p')!.hidden = rows.some(row => !row.hidden);
  };
  const validateDirectory = organizationNames && renderOrganizationDirectory(
    form.querySelector<HTMLElement>('.lp-directory')!, existing, organizationNames, () => preview(chips.values), access.linked,
  );
  form.onsubmit = event => {
    event.preventDefault();
    chips.commit();
    const invalid = validateDirectory?.(chips.values);
    if (invalid) {
      formError.textContent = invalid;
      return;
    }
    const next = new Set([...roster.members, ...chips.values, ...selections()]);
    if (next.size === members.length) {
      formError.textContent = t('请输入或选择尚未加入项目的成员。', 'Enter or select new members.');
      return;
    }
    const additions = [...next].filter(name => !existing.has(name));
    void run(async () => {
      const memberKeys = roles && organizationNames?.size
        ? Array.from(organizationNames, ([key, name]) => ({ name, key })) : undefined;
      await roster.update({ members: [...next], ...(memberKeys ? { memberKeys } : {}) });
      return additions;
    }, formError);
  };
  panel.querySelector<HTMLButtonElement>('[data-assign]')!.onclick = () => assignmentDialog(roster);
  panel.querySelectorAll<HTMLButtonElement>('[data-remove-person]').forEach(button => {
    button.onclick = () => {
      panel.querySelector('.lp-confirm')?.remove();
      const index = Number(button.dataset.removePerson);
      const name = members[index];
      const effects = teams[index].map(group => group.members.length === 1
        ? t(`“${group.name}”将变为空组。`, `“${group.name}” will be empty.`)
        : t(`该成员也将退出“${group.name}”。`, `This also removes them from “${group.name}”.`));
      const row = document.createElement('div');
      row.className = 'lp-confirm';
      const scope = t('移除范围以提交时的实际分组为准。', 'This applies to all their groups in this project at the time of removal.');
      row.innerHTML = `<p>${esc([t(`将“${name}”移出项目？`, `Remove “${name}” from the project?`), ...effects, scope].join(' '))}</p>
        <button type="button" class="ghost">${t('取消', 'Cancel')}</button>
        <button type="button" class="danger">${t('确认移除', 'Confirm removal')}</button>`;
      button.closest('li')!.append(row);
      row.querySelector('button')!.onclick = () => { row.remove(); button.focus(); };
      row.querySelector<HTMLButtonElement>('.danger')!.onclick = () => void run(() => roster.update({ removeMember: name }));
      row.querySelector('button')!.focus();
    };
  });
}

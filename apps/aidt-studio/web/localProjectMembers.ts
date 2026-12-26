import { escHtml as esc } from './activity';
import { t } from './i18n';
import { chipField, rosterChoices, selectedMembers } from './localProjectEditor';
import './localProjectMembers.css';

interface Group {
  id: string;
  name: string;
  members: string[];
}

interface Roster {
  members: string[];
  groups: Group[];
  contacts: string[];
  refresh: () => Promise<void>;
  update: (body: { members: string[] } | { removeMember: string }) => Promise<void>;
  assign: (group: Group, members: string[]) => Promise<void>;
}

export function assignedElsewhere(groups: Group[], id?: string) {
  return new Map(groups.filter(g => g.id !== id).flatMap(g => g.members.map(name => [name, g.name] as const)));
}

function assignmentDialog({ groups, members, assign }: Roster) {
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
      <fieldset><legend>${t('项目成员', 'Project members')}</legend><div></div></fieldset>` :
        `<p>${t('请先在「项目小组」中新建小组。', 'Create a group in Groups first.')}</p>`}
      <div role="alert"></div>
      <footer>
        <button type="button">${t('取消', 'Cancel')}</button>
        ${groups.length ? `<button type="submit" class="primary">${t('保存', 'Save')}</button>` : ''}
      </footer>
    </form>`;
  const form = dialog.querySelector('form')!;
  const cancel = form.querySelector<HTMLButtonElement>('[type=button]')!;
  const select = form.querySelector('select');
  let saving = false;
  function close() {
    if (saving) return;
    dialog.close?.();
    dialog.remove();
  }
  cancel.onclick = close;
  dialog.oncancel = e => { e.preventDefault(); close(); };
  dialog.onkeydown = e => e.stopPropagation();
  if (select) {
    const fields = form.querySelector('fieldset')!;
    const save = form.querySelector<HTMLButtonElement>('[type=submit]')!;
    const error = form.querySelector<HTMLElement>('[role=alert]')!;
    const showGroup = () => {
      const current = groups[select.selectedIndex];
      const stale = current.members.some(name => !members.includes(name));
      error.textContent = stale ? t('小组名单已更改，请刷新后重试。', 'Refresh the changed group roster and retry.') : '';
      fields.disabled = save.disabled = stale || !members.length;
      fields.querySelector('div')!.innerHTML = members.length
        ? rosterChoices(members, current.members, assignedElsewhere(groups, current.id))
        : `<p>${t('请先添加项目成员。', 'Add project members first.')}</p>`;
    };
    select.onchange = showGroup;
    showGroup();
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving || save.disabled) return;
      const selected = selectedMembers(fields, members);
      error.textContent = '';
      saving = select.disabled = fields.disabled = save.disabled = cancel.disabled = true;
      try {
        await assign(groups[select.selectedIndex], selected);
        saving = false;
        close();
      } catch (err) {
        error.textContent = (err as Error).message;
        saving = select.disabled = fields.disabled = save.disabled = cancel.disabled = false;
      }
    };
  } else form.onsubmit = e => e.preventDefault();
  document.body.appendChild(dialog);
  if (dialog.showModal) dialog.showModal();
  else dialog.open = true;
}

// Offline rosters have names, not authenticated accounts. Never send an
// invitation or grant organization privileges from an offline directory.
export function renderLocalProjectMembers(content: HTMLElement, roster: Roster) {
  const { members, groups } = roster;
  const candidates = [...new Set(roster.contacts)].filter(name => !members.includes(name));
  const search = t('搜索姓名或邮箱', 'Search by name or email');
  content.innerHTML = `<fieldset class="lp-roster">
    <section class="lp-roster-card">
      <header>
        <h3>${t('项目成员', 'Project members')} (${members.length})</h3>
        <button type="button" data-assign>${t('分配组员', 'Assign groups')}</button>
        <button type="button" class="ghost" data-refresh>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5m5 6a9 9 0 0 1-15 5l-3-3m0 5v-5h5"/></svg>
          ${t('刷新', 'Refresh')}</button>
      </header>
      <div role="alert"></div>
      <ul>${members.map((name, i) => {
        const teams = groups.filter(g => g.members.includes(name)).map(g => g.name).join(t('、', ', '));
        return `<li class="lp-person">
          <span class="lp-avatar" aria-hidden="true">${esc(Array.from(name)[0])}</span>
          <div>${esc(name)}<small>${esc(teams || t('未分组', 'Unassigned'))}</small></div>
          <span class="lp-role">${t('成员', 'Member')}</span>
          <button type="button" class="ghost" data-remove-person="${i}" aria-label="${esc(t(`移除 ${name}`, `Remove ${name}`))}">${t('移除', 'Remove')}</button>
        </li>`;
      }).join('')}</ul>
      ${members.length ? '' : `<p>${t('还没有项目成员。', 'No project members yet.')}</p>`}
    </section>
    <div>
      <form class="lp-roster-card">
        <h3><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="4"/><path d="M2 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2m0-16a4 4 0 0 1 0 8m3 3a4 4 0 0 1 3 4v1"/></svg>
          ${t('添加项目成员', 'Add project members')}</h3>
        <p>${t('名单仅保存在本机，不会发送邮件邀请。', 'Names are saved on this device. No invitations are sent.')}</p>
        <div class="pm-tags">
          <input id="pm-members" aria-label="${t('成员姓名', 'Member names')}" placeholder="${t('输入姓名后回车，或用逗号分隔', 'Press Enter or separate names with commas')}">
        </div>
        ${candidates.length ? `<label>${t('从本机项目中选择', 'Select from local projects')}
          <input type="search" aria-label="${search}" placeholder="${search}">
        </label>
        <div class="lp-contacts">
          ${rosterChoices(candidates, [])}
          <p hidden>${t('没有匹配的成员', 'No matches')}</p>
        </div>` : ''}
        <div role="alert"></div>
        <button type="submit" class="primary">${t('添加成员', 'Add members')}</button>
      </form>
      <section class="lp-roster-card">
        <h3><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14h4M8 7H6a5 5 0 0 0 0 10h3m6-10h3a5 5 0 0 1 0 10h-2M8 12h8"/></svg>
          ${t('通过链接邀请', 'Invite by link')}</h3>
        <p>${t('本机项目不支持在线邀请。登录后，可在组织项目的「项目成员」中通过邮件或链接邀请，并设置管理员。', 'For email invitations, links and administrator roles, sign in and open Project members in an organization project.')}</p>
      </section>
    </div>
  </fieldset>`;
  const panel = content.querySelector('fieldset')!;
  const form = panel.querySelector('form')!;
  const field = form.querySelector<HTMLInputElement>('#pm-members')!;
  const chips = chipField(field, [], false);
  const message = panel.querySelector<HTMLElement>('[role=alert]')!;
  const formError = form.querySelector<HTMLElement>('[role=alert]')!;
  const filter = form.querySelector<HTMLInputElement>('input[type=search]');
  if (filter) filter.oninput = () => {
    const term = filter.value.trim().toLowerCase();
    const rows = [...form.querySelectorAll<HTMLElement>('.lp-contacts label')];
    rows.forEach((row, i) => { row.hidden = !candidates[i].toLowerCase().includes(term); });
    form.querySelector<HTMLElement>('.lp-contacts p')!.hidden = rows.some(row => !row.hidden);
  };
  async function run(action: () => Promise<void>, error = message) {
    if (panel.disabled) return;
    message.textContent = formError.textContent = '';
    panel.disabled = true;
    try { await action(); }
    catch (err) { error.textContent = (err as Error).message; }
    finally { panel.disabled = false; }
  }
  form.onsubmit = event => {
    event.preventDefault();
    chips.commit();
    const next = new Set([...members, ...chips.values, ...selectedMembers(form, candidates)]);
    if (next.size === members.length) {
      formError.textContent = t('请输入或选择尚未加入项目的成员。', 'Enter or select new members.');
      return;
    }
    void run(() => roster.update({ members: [...next] }), formError);
  };
  panel.querySelector<HTMLButtonElement>('[data-refresh]')!.onclick = () => void run(roster.refresh);
  panel.querySelector<HTMLButtonElement>('[data-assign]')!.onclick = () => assignmentDialog(roster);
  panel.querySelectorAll<HTMLButtonElement>('[data-remove-person]').forEach(button => {
    button.onclick = () => {
      panel.querySelector('.lp-confirm')?.remove();
      const name = members[Number(button.dataset.removePerson)];
      const row = document.createElement('div');
      row.className = 'lp-confirm';
      row.innerHTML = `<p>${esc(t(`将“${name}”移出项目后，该成员也会退出所属小组。`, `Remove “${name}” from the project and their group?`))}</p>
        <button type="button" class="ghost">${t('取消', 'Cancel')}</button>
        <button type="button" class="danger">${t('确认移除', 'Confirm removal')}</button>`;
      button.closest('li')!.append(row);
      row.querySelector('button')!.onclick = () => { row.remove(); button.focus(); };
      row.querySelector<HTMLButtonElement>('.danger')!.onclick = () => void run(() => roster.update({ removeMember: name }));
      row.querySelector('button')!.focus();
    };
  });
}

import { escHtml as esc } from './activity';
import { t } from './i18n';
import { choices, requestDirectory, type LocalActor } from './localProjectDirectory';
import { showConfirmDialog } from './ui';

export interface ProjectRoles {
  founder: string;
  admins: string[];
  /** Local name to a stable, organization-specific account key. */
  accounts: Record<string, string>;
}

export type RoleUpdate = { founder: string } | { linkMember: { name: string; key: string } } | {
  roleChange: { name: string; role: 'admin' | 'member'; previousRole: 'admin' | 'member'; accountKey?: string };
};

export function projectAccess(roles?: ProjectRoles, actor?: LocalActor) {
  const linked = Object.entries(roles?.accounts ?? {});
  const viewer = linked.find(([, key]) => key === actor?.key)?.[0];
  const owner = !!roles && roles.founder === viewer;
  // Projects without recorded ownership keep their existing local workflow until confirmation.
  const manage = !roles || owner || (!!viewer && roles.admins.includes(viewer));
  const protectedNames = new Set(roles ? [roles.founder, ...roles.admins] : []);
  return {
    owner, viewer, manage, editProject: !roles || owner,
    linked: new Set(linked.map(([, key]) => key)),
    canRemove: (name: string) => manage && name !== roles?.founder && (owner || !protectedNames.has(name)),
    canDeleteGroup: (names: string[]) => manage && (owner || names.every(name => !protectedNames.has(name))),
    locked: (names: string[]) => manage ? owner ? undefined : protectedNames : new Set(names),
  };
}

export function roleActions(name: string, index: number, roles: ProjectRoles | undefined, owner: boolean) {
  const founder = roles?.founder === name;
  const admin = roles?.admins.includes(name);
  const label = founder ? t('创始人', 'Founder') : admin ? t('管理员', 'Administrator') : t('成员', 'Member');
  const change = admin ? t('设为成员', 'Make member') : t('设为管理员', 'Make administrator');
  const hint = t(`将${name}${change}`, admin ? `Demote ${name} to member` : `Make ${name} administrator`);
  return `<span class="lp-role">${label}</span>${owner && !founder
    ? `<button type="button" data-role="${index}" aria-label="${esc(hint)}">${change}</button>` : ''}`;
}

// Old projects contain names alone. A name match is only a suggestion, never proof of identity.
export function founderSetup(box: HTMLElement, actor: LocalActor, members: string[], save: (update: RoleUpdate) => void) {
  const title = t('确认创始人', 'Confirm founder');
  const name = actor.name || t('本机用户', 'Local user');
  const options = [...new Set([...members, name])];
  const device = actor.key === 'device';
  box.innerHTML = `<p>${device
    ? t('选择本机项目的创始人。此角色由本机用户管理。', 'Choose the founder for this device. This role is managed locally.')
    : esc(t(`旧项目未记录创始人。请用创建项目的账号确认「${name}」在名单中的姓名。`,
      `This project has no recorded founder. Sign in as its creator and confirm the roster name for “${name}”.`))}</p>
    <div><select aria-label="${t('创始人姓名', 'Founder name')}">
      ${options.map(n => `<option>${esc(n)}</option>`).join('')}
    </select><button type="button" data-founder>${title}</button></div>`;
  const select = box.querySelector('select')!;
  select.selectedIndex = options.indexOf(name);
  box.querySelector('button')!.onclick = async () => {
    const founder = options[select.selectedIndex];
    const scope = device ? t('本机', 'this device') : name;
    if (await showConfirmDialog(title,
      t(`将「${founder}」设为本机项目的创始人，绑定到「${scope}」。确认后无法更换，只有创始人可以任免管理员。`,
        `Set “${founder}” as founder on this device and link to “${scope}”? This cannot be changed. Only the founder can appoint administrators.`),
      title) && box.isConnected) save({ founder });
  };
}

export function wireRoleChanges(panel: HTMLElement, members: string[], roles: ProjectRoles, organization: boolean,
  save: (update: RoleUpdate) => void) {
  panel.querySelectorAll<HTMLButtonElement>('[data-role], [data-link-member]').forEach(button => {
    button.onclick = async () => {
      panel.querySelector('.lp-confirm')?.remove();
      const linkOnly = button.dataset.linkMember !== undefined;
      const name = members[Number(button.dataset.linkMember ?? button.dataset.role)];
      const admin = roles.admins.includes(name);
      const change = (accountKey?: string) => save({ roleChange: {
        name, role: admin ? 'member' : 'admin', previousRole: admin ? 'admin' : 'member',
        ...(accountKey ? { accountKey } : {}),
      } });
      if (!linkOnly && (admin || !organization || Object.hasOwn(roles.accounts, name))) return change();
      // A manual or pre-upgrade name must never silently grant access to a namesake.
      const row = document.createElement('div');
      row.className = 'lp-confirm';
      row.innerHTML = `<p role="status">${t('正在核对本组织账号…', 'Checking organization accounts…')}</p>`;
      button.closest('li')!.append(row);
      const directory = await requestDirectory();
      if (!row.isConnected) return;
      const linked = new Set(Object.values(roles.accounts));
      const accounts = directory ? choices(directory).filter(m => !linked.has(m.userId)) : [];
      const matches = accounts.filter(m => m.alias === name && !m.duplicate);
      const linkHint = t('选择与该姓名对应的组织账号。关联后角色不变，账号不能更换。', 'Choose the matching account. The role stays the same. This link is permanent.');
      const noAccounts = t('没有可关联的组织账号。请刷新后重试。', 'No accounts available. Refresh and try again.');
      row.innerHTML = `<p>${linkOnly ? (accounts.length ? linkHint : noAccounts) : directory
        ? t('选择该成员的账号。仅标注姓名不会授予账号管理权限。', 'Choose their account. A name-only label grants no account access.')
        : t('无法加载账号。可以取消后重试，或仅标注姓名。', 'Cannot load accounts. Cancel to retry or add a name-only label.')}</p>
        <select aria-label="${t('关联本组织账号', 'Link organization account')}">
        <option value="">${t('请选择账号', 'Choose an account')}</option>
        ${accounts.map((m, i) => `<option value="${i}">${esc([m.displayName, m.email].filter(Boolean).join(' · '))}</option>`).join('')}
        ${linkOnly ? '' : `<option value="local">${t('仅标注姓名', 'Name only')}</option>`}</select>
        <button type="button">${t('取消', 'Cancel')}</button>
        <button type="button" data-bind>${linkOnly ? t('确认关联', 'Confirm link') : t('确认设为管理员', 'Confirm administrator')}</button>`;
      const select = row.querySelector('select')!;
      const confirm = row.querySelector<HTMLButtonElement>('[data-bind]')!;
      if (matches.length === 1) select.value = String(accounts.indexOf(matches[0]));
      confirm.disabled = !select.value;
      select.onchange = () => { confirm.disabled = !select.value; };
      row.querySelector('button')!.onclick = () => { row.remove(); button.focus(); };
      confirm.onclick = () => {
        if (!select.value) return;
        if (select.value === 'local') return change();
        const key = accounts[Number(select.value)].userId;
        if (linkOnly) save({ linkMember: { name, key } });
        else change(key);
      };
      select.focus();
    };
  });
}

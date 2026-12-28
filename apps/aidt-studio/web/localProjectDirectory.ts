import { escHtml as esc } from './activity';
import { t } from './i18n';

interface Directory {
  orgName: string;
  members: { userId: string; displayName: string; email: string }[];
}

// The embedding shell owns the current organization and session. The actor request
// echoes the expected scope, and neither request carries credentials.
function requestHost<T>(message: { type: string; orgId?: string }, parse: (value: Record<string, unknown>) => T | null): Promise<T | null> {
  if (window.parent === window || typeof MessageChannel === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    const finish = (directory: T | null) => {
      clearTimeout(timer);
      port1.close();
      resolve(directory);
    };
    const timer = setTimeout(() => finish(null), 10000);
    port1.onmessageerror = () => finish(null);
    port1.onmessage = ({ data }) => finish(!data || typeof data !== 'object' || data.error ? null : parse(data));
    try {
      window.parent.postMessage(message, window.location.origin, [port2]);
    } catch {
      finish(null);
    }
  });
}

export interface LocalActor { key: string; name: string }

export function requestLocalActor(orgId: string): Promise<LocalActor | null> {
  return requestHost({ type: 'wsx:aidt-local-actor', orgId }, data => {
    if (data.orgId !== orgId || typeof data.key !== 'string' || !/^[0-9a-f]{64}$/.test(data.key)
      || typeof data.name !== 'string') return null;
    // A profile may use an email address as its display name. Never save that address.
    return { key: data.key, name: clean(data.name.split('@')[0]) };
  });
}

export function requestDirectory(): Promise<Directory | null> {
  return requestHost({ type: 'wsx:aidt-org-members' }, data =>
    typeof data.orgName === 'string' && Array.isArray(data.members)
    && data.members.every((m: Directory['members'][number]) =>
      typeof m?.userId === 'string' && m.userId && typeof m.displayName === 'string' && typeof m.email === 'string')
      ? { orgName: data.orgName, members: data.members } : null);
}

const clean = (name: string) => name.replace(/[,，、;；\n\r\t]+/g, ' ').trim();

// Local rosters and group assignments are keyed by name. Show the exact
// proposed name and let the user distinguish collisions before saving.
export function choices(directory: Directory) {
  const counts = new Map<string, number>();
  const members = directory.members.map(({ userId, displayName, email }) => {
    const local = clean((email || (displayName.includes('@') ? displayName : '')).split('@')[0]);
    const name = displayName.includes('@') ? local : clean(displayName) || local;
    counts.set(name, (counts.get(name) ?? 0) + 1);
    return { userId, name, local, displayName, email };
  });
  return members.map(({ userId, name, local, displayName, email }) => {
    const duplicate = counts.get(name)! > 1;
    const alias = duplicate && local && local !== name ? `${name} (${local})` : name;
    return { userId, displayName, email, alias, duplicate };
  });
}

export function renderOrganizationDirectory(
  box: HTMLElement, existing: ReadonlySet<string>, selected: Map<string, string>, changed: () => void,
  linked: ReadonlySet<string> = new Set(),
) {
  let ready = false;
  const title = t('从当前组织中选择', 'Select from your organization');
  const search = t('搜索姓名或邮箱', 'Search by name or email');
  const alias = t('本机姓名', 'Local name');
  async function load() {
    box.innerHTML = `<p role="status">${t('正在加载组织成员…', 'Loading organization members…')}</p>`;
    const directory = await requestDirectory();
    if (!box.isConnected) return;
    if (!directory) {
      box.innerHTML = `<p role="status">${t('组织成员加载失败，仍可手动输入姓名。', 'Could not load organization members. You can still enter names manually.')}</p>
        <button type="button">${t('重试', 'Retry')}</button>
        ${selected.size ? `<button type="button" data-clear>${t('清除已选组织成员', 'Clear selected organization members')}</button>` : ''}`;
      box.querySelector('button')!.onclick = load;
      const clear = box.querySelector<HTMLButtonElement>('[data-clear]');
      if (clear) clear.onclick = () => {
        selected.clear();
        clear.remove();
        changed();
      };
      return;
    }
    // If names collide, a saved name cannot identify which account was
    // selected. Keep the options available with editable local names.
    const rows = choices(directory).filter(m => !linked.has(m.userId) && (m.duplicate || !existing.has(m.alias)));
    const available = new Set(rows.map(m => m.userId));
    const hadSelections = selected.size > 0;
    for (const id of selected.keys()) if (!available.has(id)) selected.delete(id);
    ready = true;
    if (hadSelections) changed();
    const heading = directory.orgName ? `${title} · ${esc(directory.orgName)}` : title;
    if (!rows.length) {
      box.innerHTML = `<div>${heading}</div><p role="status">${t('没有可添加的组织成员。', 'No organization members to add.')}</p>`;
      return;
    }
    box.innerHTML = `<label>${heading}
      <input type="search" autocomplete="off" aria-label="${search}" placeholder="${search}"></label>
      <div class="lp-contacts">${rows.map(({ userId, displayName, email, alias: name }) => `
      <div>
        <label><input type="checkbox" ${selected.has(userId) ? 'checked' : ''}>
          <span>${esc(displayName || name || t('未设置姓名', 'Unnamed member'))}<small>${esc(email)}</small></span></label>
        <div class="lp-alias" ${selected.has(userId) ? '' : 'hidden'}>${alias}
          <input type="text" autocomplete="off" aria-label="${esc(alias + ' · ' + (email || displayName))}" value="${esc(selected.get(userId) ?? name)}">
        </div>
      </div>`).join('')}
      <p hidden>${t('没有匹配的成员', 'No matches')}</p></div>`;
    const elements = [...box.querySelectorAll<HTMLElement>('.lp-contacts > div')];
    elements.forEach((row, i) => {
      const checkbox = row.querySelector<HTMLInputElement>('[type=checkbox]')!;
      const field = row.querySelector<HTMLInputElement>('[type=text]')!;
      checkbox.onchange = field.oninput = () => {
        field.parentElement!.hidden = !checkbox.checked;
        if (checkbox.checked) selected.set(rows[i].userId, field.value.trim());
        else selected.delete(rows[i].userId);
        changed();
      };
    });
    const filter = box.querySelector<HTMLInputElement>('[type=search]')!;
    filter.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) e.preventDefault(); };
    filter.oninput = () => {
      const term = filter.value.trim().toLowerCase();
      elements.forEach((row, i) => {
        row.hidden = ![rows[i].displayName, rows[i].email].some(s => s.toLowerCase().includes(term));
      });
      box.querySelector<HTMLElement>('.lp-contacts p')!.hidden = elements.some(row => !row.hidden);
    };
  }
  void load();
  return (manual: Set<string>) => {
    if (!selected.size) return '';
    if (!ready) return t('请先加载组织成员或清除已选项。', 'Load the directory or clear your selections first.');
    const used = new Set([...existing, ...manual]);
    for (const name of selected.values()) {
      if (!name || name.includes('@') || clean(name) !== name || used.has(name)) {
        return t('请为每位勾选的成员填写不同的本机姓名，不能使用邮箱或分隔符。', 'Use a unique local name for each selection, without email addresses or separators.');
      }
      used.add(name);
    }
    return '';
  };
}

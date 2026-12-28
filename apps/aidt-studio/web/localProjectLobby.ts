import { escHtml as esc } from './activity';
import { t } from './i18n';
import { assignedElsewhere, renderLocalProjectMembers, type MemberDraft } from './localProjectMembers';
import { openLocalProjectEditor, type EditorValues } from './localProjectEditor';
import { resolveApiUrl } from './runtimeConfig';
import type { Workshop, WorkshopSummary } from './types';
import { showConfirmDialog, showToast } from './ui';
import './localProjectLobby.css';

interface Project {
  id: string;
  orgId?: string;
  title: string;
  members: string[];
  courseTag?: string;
  tags: string[];
  coverUrl: string;
  updatedAt: string;
}

interface Group extends WorkshopSummary {
  localProjectId: string;
  memberNames: string[];
  localGroupDetails?: EditorValues['localGroupDetails'];
}

interface Catalog {
  orgId?: string;
  hasUnscoped?: boolean;
  projects: Project[];
  workshops: Group[];
  skippedCount?: number;
}

interface Host {
  app: HTMLElement;
  api: <T>(path: string, init?: RequestInit) => Promise<T>;
  apiWithJobPoll: Parameters<typeof openLocalProjectEditor>[0]['apiWithJobPoll'];
  imageSettings: () => Parameters<typeof openLocalProjectEditor>[0]['imageSettings'];
  engine: () => Workshop['engine'];
  active: () => Workshop | null;
  setActive: (ws: Workshop | null) => void;
  enter: () => Promise<void>;
  academy: () => void;
  render: () => void;
}

const base = '/api/local-projects';
const projectPath = (id: string) => `${base}/${encodeURIComponent(id)}`;
const groupsPath = (id: string) => `${projectPath(id)}/groups`;
const groupPath = (id: string, wid: string) => `${groupsPath(id)}/${encodeURIComponent(wid)}`;
const groupName = (g: Group) => g.teamName || t('第一组', 'Group 1');
const finished = (g: Group) => g.confirmedCount >= 6 && g.reportConfirmed;
const filters = () => ({ q: '', tag: '', status: 'all' });

// A stable, offline cover, also used for the live preview before an ID exists.
export function projectArtwork(name: string): string {
  let seed = 0;
  for (const ch of name) seed = (Math.imul(31, seed) + ch.codePointAt(0)!) >>> 0;
  const [sky, sun, far, near] = [
    ['#f2e4cf', '#e9a349', '#a3b7a1', '#39675d'],
    ['#dbe8ef', '#fff2ce', '#87a8bb', '#364f6d'],
    ['#e8e4f2', '#ffdb9d', '#ab9ecb', '#4a5272'],
    ['#f7e5da', '#f4b385', '#d68a70', '#723e45'],
    ['#e7ecdc', '#fff7d0', '#9ab09a', '#244e4e'],
  ][seed % 5];
  const x = 106 + (seed % 413);
  const y = 85 + (seed % 75);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 300">
    <path fill="${sky}" d="M0 0h640v300H0z"/>
    <circle fill="${sun}" cx="${x}" cy="112" r="58"/>
    <path fill="${far}" d="M0 174 Q130 ${y - 70} 291 140 T640 101 V300 H0Z"/>
    <path fill="${near}" d="M0 ${y} Q100 206 250 193 T640 124 V300 H0Z"/>
    <g stroke="white" stroke-width="1.8" fill="none" opacity=".42">
      ${Array.from({ length: 11 }, (_, i) => `<path d="M-10 ${y + 10 + 16 * i} Q220 ${325 + i * 5} 380 ${202 + i * 12} T670 ${163 + i * 19}"/>`).join('')}
    </g></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function cover(name: string, url?: string): string {
  return `<img class="lp-cover" src="${esc(url ? resolveApiUrl(url) : projectArtwork(name))}" alt="">`;
}

function roster(names: string[]) {
  if (!names.length) return `<span class="lp-muted">${t('暂无成员', 'No members yet')}</span>`;
  return `<span class="lp-avatars" aria-hidden="true">${names.slice(0, 4).map(name =>
    `<i>${esc(Array.from(name)[0])}</i>`).join('')}</span>
    <span class="lp-names" title="${esc(names.join('、'))}">${esc(names.slice(0, 2).join(t('、', ', ')))}</span>
    <span class="lp-count">${t(`共 ${names.length} 人`, `${names.length} member${names.length === 1 ? '' : 's'}`)}</span>`;
}

function labels(item: Project | Group) {
  return 'courseTag' in item && item.courseTag ? [...new Set([item.courseTag, ...item.tags])] : item.tags ?? [];
}

function tagsHtml(tags: string[] = []) {
  return tags.map(tag => `<button type="button" data-tag-pick="${esc(tag)}">#${esc(tag)}</button>`).join('');
}

function progress(g: Group) {
  const count = g.confirmedCount + Number(g.reportConfirmed);
  return `<span class="lp-meter" aria-hidden="true"><i style="width:${100 * count / 7}%"></i></span>
    <span>${t('完成', 'Done')} ${count} / 7</span>`;
}

function card(item: Project | Group, groups: Group[], active?: string) {
  const isGroup = 'localProjectId' in item;
  const name = isGroup ? groupName(item) : item.title;
  const details = isGroup ? item.localGroupDetails : undefined;
  const names = isGroup ? item.memberNames : item.members;
  const id = esc(item.id);
  const enter = isGroup ? 'data-enter-ws' : 'data-enter-project';
  const label = isGroup ? t('进入工作坊', 'Open workshop') : t('进入项目', 'Open project');
  const meta = isGroup ? progress(item) : t(`${groups.length} 个小组`, `${groups.length} groups`);
  const done = isGroup ? finished(item) : groups.length && groups.every(finished);
  return `<article class="lp-card">
    <button type="button" class="lp-open" ${enter}="${id}" aria-label="${esc(label + ' · ' + name)}">
      ${cover(name, item.coverUrl)}
      <span class="lp-card-title">${esc(name)}</span>
      ${done || (isGroup && active === item.id) ? `<span class="lp-badge">${done ? t('已完成', 'Completed') : t('当前', 'Current')}</span>` : ''}
    </button>
    ${details?.description ? `<p>${esc(details.description)}</p>` : ''}
    ${details?.task ? `<p>${t('任务', 'Task')} · ${esc(details.task)}</p>` : ''}
    ${details?.scenario ? `<p>${t('负责场景', 'Scenario')} · ${esc(details.scenario)}</p>` : ''}
    <div class="lp-members">${roster(names)}</div>
    ${labels(item).length ? `<div class="lp-tags">${tagsHtml(labels(item))}</div>` : ''}
    <div class="lp-stats">${meta}<time>${esc(item.updatedAt?.slice(0, 10))}</time></div>
    <footer>
      <button type="button" class="lp-link" ${enter}="${id}" aria-label="${esc(label + ' · ' + name)}">${label} <span aria-hidden="true">→</span></button>
      <button type="button" data-edit="${id}" aria-label="${t('编辑', 'Edit')} · ${esc(name)}">${t('编辑', 'Edit')}</button>
      ${isGroup || !groups.length ? `<button type="button" data-remove="${id}" aria-label="${t('删除', 'Delete')} · ${esc(name)}">${t('删除', 'Delete')}</button>` : ''}
    </footer>
  </article>`;
}

export function showDirectoryRetry(app: HTMLElement, retry: () => Promise<void>) {
  app.className = 'lobby-wrap lp';
  app.innerHTML = `<div class="lp-empty"><p role="alert">${t('工作坊暂时无法连接。', 'Cannot connect to the workshop.')}</p><button>${t('重试', 'Retry')}</button></div>`;
  const button = app.querySelector('button')!;
  button.onclick = () => {
    button.disabled = true;
    void retry();
  };
}

export function createLocalProjectLobby(host: Host) {
  const { app, api } = host;
  const params = new URLSearchParams(location.search);
  const orgId = params.get('orgId');
  const useOrgMembers = orgId !== null && params.get('localRoster') !== '1';
  const lastGroupKey = orgId === null ? 'aidt-local-group' : 'aidt-local-group:' + orgId;
  const orgLabel = () => window.frameElement?.getAttribute('data-organization-name') || t('当前组织', 'Current organization');
  let catalog: Catalog = { projects: [], workshops: [] };
  let selected = '';
  let membersTab = false;
  const memberDrafts = new Map<string, MemberDraft>();
  let filter = filters();
  let failure = '';
  let request = 0;

  const current = () => catalog.projects.find(p => p.id === selected);
  const groupsOf = (id: string) => catalog.workshops.filter(g => g.localProjectId === id);
  const groupOf = (id: string) => groupsOf(selected).find(g => g.id === id);
  function select(id: string) {
    ++request;
    if (!groupsOf(id).some(g => g.id === host.active()?.id)) host.setActive(null);
    selected = id;
    membersTab = false;
    filter = filters();
    app.scrollTop = 0;
  }

  // Every mutation returns a fresh directory, so scope and check those responses too.
  async function directory<T extends Catalog = Catalog>(path: string, init?: RequestInit): Promise<T> {
    const url = orgId === null ? path : path + '?orgId=' + encodeURIComponent(orgId);
    const data = await (init ? api<T>(url, init) : api<T>(url));
    if (!Array.isArray(data.projects) || !Array.isArray(data.workshops) ||
        (data.orgId ?? null) !== orgId || data.projects.some(p => (p.orgId ?? null) !== orgId)) {
      throw new Error(t('无法读取本地项目列表', 'Could not read local projects'));
    }
    const ids = new Set(data.projects.map(p => p.id));
    if (data.workshops.some(g => !ids.has(g.localProjectId))) {
      throw new Error(t('小组与项目不匹配，请刷新后重试。', 'Group and project do not match. Refresh and try again.'));
    }
    return data;
  }

  function apply(data: Catalog) {
    catalog = data;
    for (const id of memberDrafts.keys()) {
      if (!catalog.projects.some(project => project.id === id)) memberDrafts.delete(id);
    }
    if (selected && !current()) select('');
    failure = '';
  }

  async function refresh(initial = false) {
    const seq = ++request;
    try {
      const result = await directory<Catalog & { active: Workshop | null }>(base);
      if (request !== seq) return;
      apply(result);
      if (initial) {
        let active = catalog.workshops.some(g => g.id === result.active?.id) ? result.active : null;
        if (/^#(overview|step-|review)/.test(location.hash)) {
          let last: string | null = null;
          try { last = sessionStorage.getItem(lastGroupKey); } catch {}
          if (last && last !== active?.id) {
            active = catalog.workshops.some(g => g.id === last)
              ? (await api<{ workshop: Workshop }>('/api/workshops/' + encodeURIComponent(last))).workshop : null;
            if (request !== seq) return;
          }
          host.setActive(active);
        }
        const restored = catalog.projects.find(p => location.hash === '#project-' + encodeURIComponent(p.id));
        if (restored) select(restored.id);
        else if (location.hash === '#overview' || /^#(step-|review)/.test(location.hash)) {
          select(catalog.workshops.find(w => w.id === active?.id)?.localProjectId || '');
        }
      }
    } catch (error) {
      if (request === seq) failure = (error as Error).message;
    }
  }

  const memberGroups = () => groupsOf(selected).map(g => ({ id: g.id, name: groupName(g), members: g.memberNames }));

  async function removeCheckedMember(project: Project, name: string) {
    // previousMembers protects the project roster but not group-only changes.
    const memberships = (data: Catalog) => data.workshops
      .filter(g => g.localProjectId === project.id && g.memberNames.includes(name))
      .map(g => JSON.stringify([g.id, groupName(g), [...g.memberNames].sort()]))
      .sort().join('\n');
    const expected = memberships(catalog);
    const seq = request;
    const latest = await directory(base);
    if (seq !== request || project.id !== selected || !membersTab || !app.classList.contains('lp')) return;
    const updated = latest.projects.find(p => p.id === project.id);
    if (latest.skippedCount || !updated || JSON.stringify(updated.members) !== JSON.stringify(project.members) ||
        expected !== memberships(latest)) {
      throw new Error(t('无法核对最新分组或名单有变动，请刷新后重新确认移除。',
        'Membership changed or could not be verified. Refresh and confirm removal again.'));
    }
    await changeMembers(projectPath(project.id), { removeMember: name, previousMembers: project.members });
  }

  async function changeMembers(path: string, body: object) {
    const seq = ++request;
    const result = await directory(path, { method: 'PATCH', body: JSON.stringify(body) });
    if (seq !== request) return;
    apply(result);
    const active = host.active();
    const group = active && groupOf(active.id);
    if (group) host.setActive({ ...active, members: group.members, updatedAt: group.updatedAt });
    if (app.classList.contains('lp')) host.render();
  }

  function edit(kind: 'project' | 'group', item?: Project | Group) {
    const project = current();
    const group = kind === 'group';
    if (group && !project) return;
    const existing = item ? {
      name: 'localProjectId' in item ? groupName(item) : item.title,
      members: 'localProjectId' in item ? item.memberNames : item.members,
      tags: item.tags || [], coverUrl: item.coverUrl,
      courseTag: 'courseTag' in item ? item.courseTag : undefined,
      localGroupDetails: 'localProjectId' in item ? item.localGroupDetails : undefined,
    } : undefined;
    const sources = group && project ? [project, ...groupsOf(project.id)] : [...catalog.projects, ...catalog.workshops];
    const suggestions = [...new Set(sources.flatMap(labels))].filter(tag => tag.length <= 32);
    openLocalProjectEditor({
      kind, existing, roster: project?.members, projectName: project?.title, suggestions,
      assignedElsewhere: assignedElsewhere(memberGroups(), item?.id),
      courseTags: [...new Set(catalog.projects.flatMap(p => p.courseTag ? [p.courseTag] : []))].sort(),
      defaultCover: projectArtwork, apiWithJobPoll: host.apiWithJobPoll, imageSettings: host.imageSettings(),
      async onSave({ name, members, ...values }: EditorValues) {
        const path = group
          ? item ? groupPath(project!.id, item.id) : groupsPath(project!.id)
          : item ? projectPath(item.id) : base;
        const body = group
          ? { ...values, members, teamName: name, ...(item ? { previousMembers: existing!.members } : { engine: host.engine() }) }
          : { ...values, title: name };
        const result = await directory<Catalog & { project?: Project; workshop?: Workshop }>(path, {
          method: item ? 'PATCH' : 'POST', body: JSON.stringify(body),
        });
        ++request;
        apply(result);
        // Creation already returns the persisted list. Do not repeat the POST or
        // replace its result with an older list while the next view is opening.
        if (group && result.workshop && host.active()?.id === result.workshop.id) host.setActive(result.workshop);
        if (!group && result.project) {
          const active = host.active();
          if (active && groupsOf(result.project.id).some(g => g.id === active.id)) {
            host.setActive({ ...active, title: result.project.title });
          }
          if (!item) select(result.project.id);
        }
        if (group) membersTab = false;
        filter = filters();
        host.render();
      },
    });
  }

  async function remove(item: Project | Group) {
    const group = 'localProjectId' in item;
    const name = group ? groupName(item) : item.title;
    const text = group
      ? t(`删除「${name}」会一并删除本组的资料、进度和报告，无法恢复。`, `Delete “${name}” and its materials, progress and reports? This cannot be undone.`)
      : t(`确定删除空项目「${name}」吗？`, `Delete the empty project “${name}”?`);
    if (!await showConfirmDialog(group ? t('删除小组', 'Delete group') : t('删除项目', 'Delete project'), text, t('删除', 'Delete'), true)) return;
    const path = group ? groupPath(item.localProjectId, item.id) : projectPath(item.id);
    const result = await directory(path, { method: 'DELETE' });
    ++request;
    apply(result);
    if (group && host.active()?.id === item.id) host.setActive(null);
    host.render();
  }

  // Old device records have no trustworthy organization. Only inspect them on
  // demand, outside the searchable catalog, and never claim them on sign-in.
  async function listUnassigned(panel: HTMLDetailsElement) {
    const list = panel.querySelector('div')!;
    list.textContent = t('正在读取本机项目…', 'Loading device projects…');
    try {
      const data = await api<Catalog>(base);
      if (data.orgId != null || data.projects.some(p => p.orgId != null)) throw new Error();
      list.innerHTML = data.projects.length ? data.projects.map(p => {
        const teams = data.workshops.filter(g => g.localProjectId === p.id).map(groupName);
        const label = [p.title, teams.join('、'), p.updatedAt?.slice(0, 10)].filter(Boolean).join(' · ');
        return `<div><span>${esc(label)}</span><button type="button" data-assign-project="${esc(p.id)}">${t('归入当前组织', 'Assign to this organization')}</button></div>`;
      }).join('') : t('没有未归属的项目。', 'No unassigned projects.');
    } catch {
      list.textContent = t('读取失败，请收起后重新展开。', 'Could not load projects. Close and reopen to retry.');
    }
  }

  async function assignProject(id: string, button: HTMLButtonElement) {
    const name = button.previousElementSibling?.textContent;
    const org = orgLabel();
    const message = t(`将「${name}」及其小组归入「${org}」后，只会在该组织的本机项目中显示。资料不会上传到云端。`,
      `“${name}” and its groups will only appear in local projects for “${org}”. Nothing will be uploaded.`);
    if (!await showConfirmDialog(t('确认项目归属', 'Confirm organization'), message, t('确认归入', 'Assign'))) return;
    if (!button.isConnected || !orgId || selected) return;
    const seq = ++request;
    const data = await directory(projectPath(id), { method: 'PATCH', body: JSON.stringify({ assignUnscoped: true }) });
    if (seq !== request || !app.classList.contains('lp')) return;
    apply(data);
    if (data.projects.some(p => p.id === id)) select(id);
    host.render();
  }

  function render() {
    app.className = 'lobby-wrap lp';
    if (failure) {
      app.innerHTML = `<div class="lp-empty"><p role="alert">${esc(failure)}</p><button type="button" data-retry>${t('重试', 'Retry')}</button></div>`;
      return;
    }
    const project = current();
    const groups = groupsOf(selected);
    const list = project ? groups : catalog.projects;
    const tagList = [...new Set(list.flatMap(labels))];
    if (!tagList.includes(filter.tag)) filter.tag = '';
    const hash = project ? '#project-' + encodeURIComponent(project.id) : '#lobby';
    if (location.hash !== hash) location.hash = hash;
    const newLabel = project ? t('新建小组', 'New group') : t('新建项目', 'New project');
    const emptyText = project
      ? t('还没有小组。创建小组后即可进入工作坊，每组独立保存进度和报告。', 'Create a group to start a workshop. Each group keeps its own progress and reports.')
      : t('还没有项目。先创建项目，再在项目里添加小组。', 'Create a project, then add groups to it.');
    const nav = project ? `<button type="button" class="lp-back" data-projects>← ${t('我的项目', 'My projects')}</button>` : '';
    const warning = catalog.skippedCount
      ? `<p role="alert" class="lp-warning">${t('部分本机记录无法读取，原文件已保留。', 'Some local records could not be read. Their files are unchanged.')}
          <button type="button" data-retry>${t('重试', 'Retry')}</button></p>` : '';
    app.innerHTML = `${warning}${nav}
      <header class="lp-header">
        ${project ? cover(project.title, project.coverUrl) : ''}
        <div class="lp-heading">
          <h1>${project ? esc(project.title) : t('我的项目', 'My projects')}</h1>
          ${project ? `<div class="lp-members">${roster(project.members)}</div>` :
            `<p>${orgId ? esc(orgLabel()) + ' · ' : ''}${t(`共 ${list.length} 个项目`, `${list.length} projects`)} · ${t('选择项目，管理小组与成员', 'Select a project to manage groups and members')}</p>`}
          ${project && labels(project).length ? `<div class="lp-tags">${labels(project).map(tag => `<span>#${esc(tag)}</span>`).join('')}</div>` : ''}
        </div>
        <div class="lp-actions">
          <button type="button" ${project ? 'data-edit-project' : 'id="lobby-open-academy"'}>${project ? t('编辑项目', 'Edit project') : t('学习中心', 'Learning hub')}</button>
          <button type="button" class="lp-primary" id="btn-lobby-new"><span aria-hidden="true">＋</span> ${newLabel}</button>
        </div>
      </header>
      ${!project && orgId && catalog.hasUnscoped ? `<details class="lp-unassigned">
        <summary>${t('未归属的本机项目', 'Unassigned projects on this device')}</summary>
        <div aria-live="polite"></div>
      </details>` : ''}
      ${project ? `<nav class="lp-tabs">
        <button type="button" data-tab="groups" aria-pressed="${!membersTab}">${t('项目小组', 'Groups')} (${groups.length})</button>
        <button type="button" data-tab="members" aria-pressed="${membersTab}">${t('项目成员', 'Members')} (${project.members.length})</button>
      </nav>` : ''}
      <section id="lobby-teams-list"></section>`;
    const unassigned = app.querySelector<HTMLDetailsElement>('.lp-unassigned');
    if (unassigned) unassigned.ontoggle = () => {
      if (unassigned.open) void listUnassigned(unassigned);
      else unassigned.querySelector('div')!.replaceChildren();
    };
    const content = app.querySelector<HTMLElement>('#lobby-teams-list')!;
    if (project && membersTab) {
      const draft = memberDrafts.get(project.id) ?? { names: [], contacts: [], text: '' };
      memberDrafts.set(project.id, draft);
      renderLocalProjectMembers(content, {
        draft,
        members: project.members,
        groups: memberGroups(),
        organization: useOrgMembers,
        contacts: useOrgMembers ? [] : catalog.projects.flatMap(p => p.members),
        refresh: async () => { await refresh(); if (app.classList.contains('lp')) host.render(); },
        update: body => 'removeMember' in body
          ? removeCheckedMember(project, body.removeMember)
          : changeMembers(projectPath(project.id), { ...body, previousMembers: project.members }),
        assign: (group, members) => changeMembers(groupPath(project.id, group.id), { members, previousMembers: group.members }),
      });
      return;
    }
    if (!list.length) {
      content.innerHTML = `<div class="lp-empty"><p>${emptyText}</p><button type="button" data-new>${newLabel}</button>
        ${project ? `<button type="button" data-tab="members">${t('添加项目成员', 'Add project members')}</button>` : ''}</div>`;
      return;
    }
    content.innerHTML = `<div class="lp-toolbar">
      <div class="lp-filters">${[['all', t('全部','All')], ['active', t('进行中','In progress')], ['done', t('已完成','Completed')]]
        .map(([id, text]) => `<button type="button" data-status="${id}" aria-pressed="${filter.status === id}">${text}</button>`).join('')}</div>
      <input type="search" id="lobby-search" aria-label="${t('搜索', 'Search')}" placeholder="${project ? t('搜索小组、成员或标签', 'Search groups, members or tags') : t('搜索项目、小组、成员或标签', 'Search projects, groups, members or tags')}" value="${esc(filter.q)}">
      </div>
      ${tagList.length ? `<div class="lp-tags lp-tag-filter"><button type="button" data-tag-pick="">${t('全部标签','All tags')}</button>${tagsHtml(tagList)}</div>` : ''}
      <div class="lp-tags lp-results" hidden>
        <span role="status"></span>
        <button type="button" data-clear>${t('清除筛选', 'Clear filters')}</button>
      </div>
      <div class="lp-grid"></div>`;
    const search = content.querySelector<HTMLInputElement>('#lobby-search')!;
    const refreshGrid = () => {
      const q = filter.q.trim().toLowerCase();
      const grid = content.querySelector<HTMLElement>('.lp-grid')!;
      grid.innerHTML = list.map(item => {
        const group = 'localProjectId' in item;
        const children = group ? [item] : groupsOf(item.id);
        const done = children.length > 0 && children.every(finished);
        if (filter.status !== 'all' && done !== (filter.status === 'done')) return '';
        if (filter.tag && !labels(item).includes(filter.tag)) return '';
        const terms = [item.title, ...labels(item), ...(group ? [] : item.members),
          ...children.flatMap(g => [groupName(g), ...g.memberNames, ...(g.tags || []), ...Object.values(g.localGroupDetails || {})])];
        if (q && !terms.some(term => term.toLowerCase().includes(q))) return '';
        return card(item, children, host.active()?.id);
      }).join('');
      const results = content.querySelector<HTMLElement>('.lp-results')!;
      results.hidden = !q && !filter.tag && filter.status === 'all' && !!grid.childElementCount;
      results.querySelector('span')!.textContent = grid.childElementCount
        ? t(`找到 ${grid.childElementCount} 项`, `Results: ${grid.childElementCount}`)
        : t('没有符合条件的结果', 'No matching results');
    };
    content.querySelectorAll<HTMLButtonElement>('.lp-tag-filter button').forEach(btn =>
      btn.setAttribute('aria-pressed', String(btn.dataset.tagPick === filter.tag)));
    search.oninput = () => { filter.q = search.value; refreshGrid(); };
    refreshGrid();
  }

  async function handle(btn: HTMLButtonElement) {
    const d = btn.dataset;
    if ('retry' in d) { await refresh(Boolean(failure) && !selected); host.render(); return; }
    if (d.assignProject) return assignProject(d.assignProject, btn);
    if (btn.id === 'lobby-open-academy') { ++request; return host.academy(); }
    if ('projects' in d) select('');
    else if (d.enterProject) select(d.enterProject);
    else if (d.enterWs) {
      const group = groupOf(d.enterWs);
      if (!group) return;
      const seq = ++request;
      const result = await api<{workshop: Workshop}>(`/api/workshops/${encodeURIComponent(group.id)}`);
      if (seq !== request || selected !== group.localProjectId || !app.classList.contains('lp')) return;
      if (result.workshop?.id !== group.id) throw new Error(t('无法读取小组工作坊', 'Could not load this group'));
      try { sessionStorage.setItem(lastGroupKey, group.id); } catch {}
      host.setActive(result.workshop);
      await host.enter();
      return;
    } else if ('new' in d || btn.id === 'btn-lobby-new') return edit(selected ? 'group' : 'project');
    else if ('editProject' in d) return edit('project', current());
    else if (d.edit || d.remove) {
      const id = d.edit || d.remove;
      const item = selected ? groupOf(id!) : catalog.projects.find(p => p.id === id);
      if (!item) return;
      if (d.edit) return edit(selected ? 'group' : 'project', item);
      return remove(item);
    } else if (d.tab) membersTab = d.tab === 'members';
    else if (d.status) filter.status = d.status;
    else if (d.tagPick !== undefined) filter.tag = d.tagPick;
    else if ('clear' in d) filter = filters();
    else return;
    render();
    if ('clear' in d) app.querySelector<HTMLInputElement>('#lobby-search')?.focus();
  }

  app.addEventListener('error', event => {
    const img = event.target;
    if (img instanceof HTMLImageElement && img.matches('.lp-cover') && !img.src.startsWith('data:')) {
      img.src = projectArtwork(img.nextElementSibling?.textContent || '');
    }
  }, true);

  app.addEventListener('click', event => {
    if (!app.classList.contains('lp') || !(event.target instanceof Element)) return;
    const btn = event.target.closest('button');
    if (!btn || btn.closest('.lp-roster')) return;
    btn.disabled = true;
    void handle(btn).catch(error => showToast(error.message, 'error')).finally(() => { btn.disabled = false; });
  });
  return { refresh, render };
}

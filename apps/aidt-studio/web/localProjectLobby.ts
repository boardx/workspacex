import { escHtml as esc } from './activity';
import { displayCourses, groupResultLabel, groupSearchLabel, groupStepsHint, groupUpdatedTime, matchesGroupDetails } from './projectDirectory';
import { getLang, t } from './i18n';
import { assignedElsewhere, renderLocalProjectMembers, type MemberDraft } from './localProjectMembers';
import { openLocalProjectEditor, projectCourses, type EditorValues } from './localProjectEditor';
import { resolveApiUrl } from './runtimeConfig';
import type { Workshop, WorkshopSummary } from './types';
import { showConfirmDialog, showToast } from './ui';
import { requestLocalActor, type LocalActor } from './localProjectDirectory';
import { projectAccess, type ProjectRoles } from './localProjectRoles';
import { icon } from './localProjectIcons';
import { defaultCoverDataUri, renderWorkshopProgress } from './groupArtwork';
import { projectArtwork } from './localProjectArtwork';
import './localProjectLobby.css';

interface Project {
  id: string;
  orgId?: string;
  title: string;
  members: string[];
  roles?: ProjectRoles;
  courseTag?: string;
  courseTags?: string[];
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
const filters = () => ({ q: '', tag: '', course: '', status: 'all' });
const groupArtwork = (name: string) => defaultCoverDataUri(name, name);

function cover(name: string, url?: string, group = false) {
  const src = url ? resolveApiUrl(url) : group ? groupArtwork(name) : projectArtwork(name);
  return `<img class="lp-cover" src="${esc(src)}" alt="" data-name="${esc(name)}">`;
}

function labels(item: Project | Group) {
  return 'localProjectId' in item ? item.tags ?? [] : [...new Set([...projectCourses(item), ...item.tags])];
}

function tagsHtml(tags: string[] = []) {
  return tags.map(tag => `<button type="button" data-tag-pick="${esc(tag)}">#${esc(tag)}</button>`).join('');
}

function projectCard(project: Project, actor?: LocalActor) {
  const { title, members } = project;
  const access = projectAccess(project.roles, actor);
  const id = esc(project.id);
  const name = esc(title);
  const open = t('进入项目', 'Open project');
  const edit = t('编辑项目', 'Edit project');
  const manage = access.manage ? t('成员与邀请', 'Members & Invite') : t('项目成员', 'Project members');
  const names = esc(members.join(t('、', ', ')));
  const courses = displayCourses(projectCourses(project), getLang() === 'en');
  const avatars = members.slice(0, 3).map(member => {
    const initials = Array.from(member.trim()).slice(0, /^[a-z]/i.test(member) ? 2 : 1).join('').toUpperCase();
    return `<i>${esc(initials)}</i>`;
  }).join('');
  return `<article class="lp-card lp-project">
    <button type="button" class="lp-open" data-enter-project="${id}" aria-label="${open} · ${name}">
      ${cover(title, project.coverUrl)}
      <span class="lp-title-row"><strong title="${name}">${name}</strong><span>${open} ${icon('enter')}</span></span>
      ${courses.length ? `<span class="lp-courses">${courses.map(course => `<span class="lp-course">${esc(course)}</span>`).join('')}</span>` : ''}
    </button>
    ${access.editProject ? `<button type="button" data-edit="${id}" aria-label="${edit} · ${name}">${icon('edit', 14)}${edit}</button>` : ''}
    <button type="button" class="lp-manage" data-project-members="${id}" aria-label="${manage} · ${name}">
      ${avatars ? `<span class="lp-avatars" aria-hidden="true">${avatars}</span>` : ''}
      <span class="lp-summary">
        <strong>${t(`${members.length} 位成员`, `${members.length} member${members.length === 1 ? '' : 's'}`)}</strong>
        <span title="${names}">${names || t('暂无成员', 'No members yet')}</span>
      </span>
      <span title="${manage}">${icon(access.manage ? 'addMember' : 'users')}<span>${manage}</span></span>
    </button>
  </article>`;
}

// Only guide ordinary members with an explicit organization account binding.
// This is local navigation, not a security boundary. Device projects and
// historical rosters without account bindings retain their shared workflow.
function boundMember(project: Project, actor?: LocalActor) {
  const { viewer, manage } = projectAccess(project.roles, actor);
  return project.orgId && actor?.key !== 'device' && viewer && !manage && project.members.includes(viewer) ? viewer : undefined;
}

function canOpenGroup(group: Group, project: Project, actor?: LocalActor) {
  const member = boundMember(project, actor);
  return !member || group.memberNames.includes(member);
}

function groupCard(group: Group, project: Project, active: string | undefined, actor: LocalActor | undefined, canJoin: boolean) {
  const access = projectAccess(project.roles, actor);
  const mine = !!access.viewer && group.memberNames.includes(access.viewer);
  const canOpen = canOpenGroup(group, project, actor);
  const canEdit = access.manage || mine;
  const name = groupName(group);
  const details = group.localGroupDetails;
  const id = esc(group.id);
  const renderHexProgressHtml = (design: number) => renderWorkshopProgress(design, group.reportConfirmed);
  const label = t('进入工作坊', 'Open workshop');
  const current = active === group.id;
  const names = group.memberNames;
  const count = t(`${names.length} 人`, `${names.length} member${names.length === 1 ? '' : 's'}`);
  const done = Math.max(0, Math.min(6, group.confirmedCount));
  const reported = group.reportConfirmed ? t('已成稿', 'Report done') : done === 6 ? t('待确认报告', 'Report pending') : '';
  return `<article class="lp-card lp-group" data-current="${current}" data-mine="${mine}">
    <button type="button" class="lp-open" ${canOpen ? `data-enter-ws="${id}" aria-label="${label} · ${esc(name)}"` : 'disabled'}>
      ${cover(name, group.coverUrl, true)}
      <strong>${esc(name)}</strong>
      ${mine || current ? `<span class="lp-badge">${mine ? t('我的小组', 'My group') : t('当前小组', 'Current group')}</span>` : ''}
    </button>
    <div class="lp-group-body">
      <span class="lp-muted">${esc(project.title)}</span>
      ${details?.description ? `<p>${esc(details.description)}</p>` : ''}
      ${details?.task ? `<p>${t('任务', 'Task')} · ${esc(details.task)}</p>` : ''}
      ${details?.scenario ? `<p>${t('负责场景', 'Scenario')} · ${esc(details.scenario)}</p>` : ''}
      ${group.tags?.length ? `<div class="lp-tags">${tagsHtml(group.tags)}</div>` : ''}
      <div class="lp-members">${icon('users')}
        <span>${esc(names.slice(0, 3).join(t('、', ', '))) || t('暂无成员', 'No members yet')}${names.length > 3 ? '…' : ''}</span>
        ${names.length > 3 ? `<button type="button" data-expand="${id}" aria-expanded="false">${count}</button>` : `<span>${count}</span>`}
      </div>
      <div class="lp-stats">${renderHexProgressHtml(done)}${reported ? `<span>${reported}</span>` : ''}
        <time datetime="${esc(group.updatedAt)}">${groupUpdatedTime(group.updatedAt)}</time>
      </div>
      <footer>
        ${canOpen ? `<button type="button" class="lp-primary" data-enter-ws="${id}" aria-label="${label} · ${esc(name)}">${label}</button>`
          : canJoin ? `<button type="button" class="lp-primary" data-join="${id}" aria-label="${t('加入小组', 'Join group')} · ${esc(name)}">${t('加入小组', 'Join group')}</button>`
          : `<span class="lp-muted">${t('仅本组成员可进入', 'Group members only')}</span>`}
        ${canEdit ? `<button type="button" data-edit="${id}" aria-label="${t('编辑小组', 'Edit group')} · ${esc(name)}">${icon('edit', 14)}${t('编辑小组', 'Edit group')}</button>` : ''}
        ${access.canDeleteGroup(names) ? `<button type="button" data-remove="${id}" aria-label="${t('删除', 'Delete')} · ${esc(name)}">${t('删除', 'Delete')}</button>` : ''}
      </footer>
    </div>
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
  let actor: LocalActor | undefined;
  let catalog: Catalog = { projects: [], workshops: [] };
  let selected = '';
  let membersTab = false;
  const memberDrafts = new Map<string, MemberDraft>();
  let filter = filters();
  let failure = '';
  let request = 0;
  let joining = false;

  const courseTags = () => [...new Set(catalog.projects.flatMap(projectCourses))]
    .sort((a, b) => a.localeCompare(b, t('zh', 'en')));
  const current = () => catalog.projects.find(p => p.id === selected);
  const groupsOf = (id: string) => catalog.workshops.filter(g => g.localProjectId === id);
  const groupOf = (id: string) => groupsOf(selected).find(g => g.id === id);
  function accessibleGroup(id?: string) {
    const group = catalog.workshops.find(g => g.id === id);
    const project = group && catalog.projects.find(p => p.id === group.localProjectId);
    return group && project && canOpenGroup(group, project, actor) ? group : undefined;
  }

  function updateJoinButtons() {
    app.querySelectorAll<HTMLButtonElement>('[data-join], [data-refresh-groups], [data-retry]')
      .forEach(button => { button.disabled = joining; });
  }
  function select(id: string) {
    ++request;
    if (!groupsOf(id).some(g => g.id === host.active()?.id)) host.setActive(null);
    selected = id;
    membersTab = false;
    filter = filters();
    app.scrollTop = 0;
  }

  const route = () => selected ? '#project-' + encodeURIComponent(selected) + (membersTab ? '?members=1' : '') : '#lobby';
  function readRoute() {
    const [hash, query] = location.hash.split('?');
    const project = catalog.projects.find(p => hash === '#project-' + encodeURIComponent(p.id));
    if (!project && hash !== '#lobby') return false;
    const id = project?.id ?? '';
    if (selected !== id) select(id);
    membersTab = !!project && new URLSearchParams(query).get('members') === '1';
    return true;
  }

  function canLeave() {
    if (joining) {
      showToast(t('正在加入小组，请稍候。', 'Joining group. Please wait.'), 'warn');
      return false;
    }
    if (!memberDrafts.get(selected)?.pending) return true;
    showToast(t('正在更新项目成员，请稍候。', 'Updating project members. Please wait.'), 'warn');
    return false;
  }

  // Back/forward can change the iframe hash without clicking a Studio button.
  // Ignore our own writes so that drafts, search and focus survive rendering.
  window.addEventListener('hashchange', () => {
    if (!app.isConnected || !app.classList.contains('lp') || failure || location.hash === route()) return;
    if (!/^#(project-|lobby$)/.test(location.hash)) return;
    if (document.querySelector('dialog[open], [aria-modal=true]') || !canLeave() || !readRoute()) {
      history.replaceState(history.state, '', route());
      return;
    }
    app.scrollTop = 0;
    render();
  });

  // Every mutation returns a fresh directory, so scope and check those responses too.
  async function directory<T extends Catalog = Catalog>(path: string, init?: RequestInit): Promise<T> {
    const url = orgId === null ? path : path + '?orgId=' + encodeURIComponent(orgId);
    if (init && actor) {
      init = { ...init, headers: { 'Content-Type': 'application/json', 'x-aidt-local-actor': actor.key } };
    }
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
    const active = host.active();
    if (active && !accessibleGroup(active.id)) host.setActive(null);
    for (const id of memberDrafts.keys()) {
      if (!catalog.projects.some(project => project.id === id)) memberDrafts.delete(id);
    }
    if (selected && !current()) select('');
    failure = '';
  }

  async function refresh(initial = false) {
    const seq = ++request;
    try {
      // Account bindings never come from the URL, roster order or the organization role.
      if (useOrgMembers && embedded) {
        const identity = await requestLocalActor(orgId);
        if (seq !== request) return;
        if (!identity) throw new Error(t('无法确认当前组织账号，请重试。', 'Cannot verify your organization account. Try again.'));
        if (identity.key !== actor?.key) memberDrafts.clear();
        actor = identity;
      } else if (!useOrgMembers) actor = { key: 'device', name: '' };
      const result = await directory<Catalog & { active: Workshop | null }>(base);
      if (request !== seq) return;
      apply(result);
      if (initial) {
        let active = accessibleGroup(result.active?.id) ? result.active : null;
        if (/^#(overview|step-|review)/.test(location.hash)) {
          let last: string | null = null;
          try { last = sessionStorage.getItem(lastGroupKey); } catch {}
          if (last && last !== active?.id) {
            active = accessibleGroup(last)
              ? (await api<{ workshop: Workshop }>('/api/workshops/' + encodeURIComponent(last))).workshop : null;
            if (request !== seq) return;
            if (active?.id !== last) active = null;
          }
          host.setActive(active);
        }
        if (!readRoute() && /^#(overview|step-|review)/.test(location.hash)) {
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
        JSON.stringify(updated.roles) !== JSON.stringify(project.roles) || expected !== memberships(latest)) {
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
      courseTags: 'localProjectId' in item ? undefined : projectCourses(item),
      localGroupDetails: 'localProjectId' in item ? item.localGroupDetails : undefined,
    } : undefined;
    const sources = group && project ? [project, ...groupsOf(project.id)] : [...catalog.projects, ...catalog.workshops];
    const suggestions = [...new Set(sources.flatMap(labels))].filter(tag => tag.length <= 32);
    openLocalProjectEditor({
      kind, existing, roster: project?.members, projectName: project?.title, suggestions,
      assignedElsewhere: assignedElsewhere(memberGroups(), item?.id),
      lockedMembers: project && projectAccess(project.roles, actor).locked(project.members),
      courseTags: courseTags(),
      defaultCover: group ? groupArtwork : projectArtwork, apiWithJobPoll: host.apiWithJobPoll, imageSettings: host.imageSettings(),
      async onSave({ name, members, ...values }: EditorValues) {
        const path = group
          ? item ? groupPath(project!.id, item.id) : groupsPath(project!.id)
          : item ? projectPath(item.id) : base;
        const body = group
          ? { ...values, teamName: name,
              ...(item ? { previousMembers: existing!.members } : { engine: host.engine() }),
              ...(projectAccess(project?.roles, actor).manage ? { members } : {}) }
          : { ...values, title: name, ...(!item && actor && actor.key !== 'device'
            ? { founder: actor.name || t('本机用户', 'Local user') } : {}) };
        const result = await directory<Catalog & { project?: Project; workshop?: Workshop }>(path, {
          method: item ? 'PATCH' : 'POST', body: JSON.stringify(body),
        });
        if (!group && values.courseTags && (!result.project ||
            JSON.stringify(projectCourses(result.project)) !== JSON.stringify(values.courseTags))) {
          throw new Error(t('课程标签未保存，请更新客户端后重试。', 'Course tags were not saved. Update the app and try again.'));
        }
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

  const embedded = !!window.frameElement?.hasAttribute('data-local-directory');

  function renderNavigation() {
    const left = document.querySelector('#topbar .topbar-left');
    if (!left) return;
    const right = document.querySelector('#topbar .topbar-right');
    if (embedded && orgId && right && !right.querySelector('.lp-org')) {
      const org = document.createElement('span');
      org.className = 'lp-org';
      org.textContent = org.title = orgLabel();
      right.prepend(org);
    }
    if (left.querySelector(current() ? 'button.lp-back' : 'a.lp-back')) return;
    left.querySelector('.lp-back')?.remove();
    if (current()) {
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'lp-back';
      back.dataset.projects = '';
      back.innerHTML = icon('back') + t('我的项目', 'My projects');
      back.onclick = () => { if (canLeave()) { select(''); render(); } };
      left.prepend(back);
    } else if (embedded) {
      left.insertAdjacentHTML('afterbegin', `<a class="lp-back" href="/home" target="_top">${icon('back')}${t('返回 WorkspaceX', 'Back to WorkspaceX')}</a>`);
    }
  }

  function render() {
    app.className = 'lobby-wrap lp';
    renderNavigation();
    if (failure) {
      app.innerHTML = `<div class="lp-empty"><p role="alert">${esc(failure)}</p><button type="button" data-retry>${t('重试', 'Retry')}</button></div>`;
      return;
    }
    const project = current();
    const groups = groupsOf(selected);
    const en = getLang() === 'en';
    const list = project ? groups : catalog.projects;
    const hash = route();
    if (location.hash !== hash) location.hash = hash;
    const newLabel = project ? t('新建小组', 'New group') : t('新建项目', 'New project');
    const access = projectAccess(project?.roles, actor);
    const viewer = project && boundMember(project, actor);
    const canJoin = !!viewer && !groups.some(g => g.memberNames.includes(viewer));
    const newButton = !access.manage ? '' : `<button type="button" class="lp-primary" id="btn-lobby-new">${icon('plus', 17)}${newLabel}</button>`;
    const warning = catalog.skippedCount
      ? `<p role="alert" class="lp-warning">${t('部分本机记录无法读取，原文件已保留。', 'Some local records could not be read. Their files are unchanged.')}
          <button type="button" data-retry>${t('重试', 'Retry')}</button></p>` : '';
    app.classList.toggle('lp-detail', !!project);
    app.innerHTML = `${warning}
      ${project && !document.querySelector('#topbar .lp-back') ? `<button type="button" class="lp-back" data-projects>${icon('back')}${t('我的项目', 'My projects')}</button>` : ''}
      <header class="lp-header">
        <div class="lp-heading">
          ${project ? `<p class="lp-kicker">AIDT · ${t('项目', 'Project')}</p>
            <h1>${esc(project.title)}</h1>` :
          `<p>AIDT · ${t('七步工作坊', '7-Step Workshop')}</p>
            <h1>${t('我的项目', 'My projects')}</h1>
            <p>${t('选择项目，进入小组工作坊或管理项目成员。', 'Choose a project to open a group workshop or manage members.')}</p>`}
        </div>
        ${project ? (membersTab ? '' : `<div class="lp-actions">
          <button type="button" data-refresh-groups aria-label="${t('刷新小组', 'Refresh groups')}">${icon('refresh', 15)}${t('刷新', 'Refresh')}</button>
          ${access.manage ? `<button type="button" data-tab="members">${icon('users')}${t('邀请项目成员', 'Invite project members')}</button>` : ''}
          ${newButton}
        </div>`) : `<div class="lp-actions">
          <button type="button" id="lobby-open-academy">${icon('book')}${t('学习中心', 'Learning hub')}</button>
          ${newButton}
        </div>`}
      </header>
      ${project ? `<nav class="lp-tabs" aria-label="${t('项目', 'Project')}">
        <button type="button" data-tab="groups" aria-pressed="${!membersTab}"
          title="${groupStepsHint(en)}">${icon('groups', 17)}${t('项目小组', 'Groups')}</button>
        <button type="button" data-tab="members" aria-pressed="${membersTab}">${icon('users', 17)}${t('项目成员', 'Project members')}</button>
      </nav>` : ''}
      <section id="lobby-teams-list"></section>
      ${!project && orgId && catalog.hasUnscoped ? `<details class="lp-unassigned">
        <summary>${t('未归属的本机项目', 'Unassigned projects on this device')}</summary>
        <div aria-live="polite"></div>
      </details>` : ''}`;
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
        roles: project.roles, actor,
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
      content.innerHTML = project
        ? `<div class="lp-empty">${icon('groups', 32)}<h2>${t('项目里还没有小组', 'No groups yet')}</h2>
          <p>${access.manage ? t('新建小组后就可以进入 AIDT 工作坊。', 'Create a group to start a workshop.')
            : t('请联系项目管理员新建小组。', 'Ask a project administrator to create a group.')}</p></div>
          ${access.editProject ? `<button type="button" class="lp-delete-empty" data-remove-project>${t('删除空项目', 'Delete empty project')}</button>` : ''}`
        : `<div class="lp-empty"><p>${t('还没有项目。先创建项目，再在项目里添加小组。', 'Create a project, then add groups to it.')}</p>
          <button type="button" data-new>${newLabel}</button></div>`;
      return;
    }
    const tagList = [...new Set(groups.flatMap(labels))];
    if (!tagList.includes(filter.tag)) filter.tag = '';
    const searchLabel = project ? groupSearchLabel(en) : t('搜索项目、课程或成员', 'Search projects, courses or members');
    const courseOptions = courseTags();
    if (filter.course.startsWith('tag:') && !courseOptions.includes(filter.course.slice(4))) filter.course = '';
    content.innerHTML = `<div class="lp-toolbar">
      <label class="lp-search">${icon('search')}
        <input type="search" id="lobby-search" aria-label="${searchLabel}" placeholder="${searchLabel}" value="${esc(filter.q)}">
      </label>
      ${project ? `<div class="lp-filters">${[['all', t('全部','All')], ['active', t('进行中','In progress')], ['done', t('已完成','Completed')]]
        .map(([id, text]) => `<button type="button" data-status="${id}" aria-pressed="${filter.status === id}">${text}</button>`).join('')}</div>
        ${tagList.length ? `<div class="lp-tags lp-tag-filter"><button type="button" data-tag-pick="">${t('全部标签','All tags')}</button>${tagsHtml(tagList)}</div>` : ''}` :
        `<select id="lp-course" aria-label="${t('按课程筛选', 'Filter by course')}">
          <option value="">${t('全部课程', 'All courses')}</option>
          <option value="untagged">${t('未设置课程', 'No course assigned')}</option>
          ${courseOptions.map(name => `<option value="tag:${esc(name)}">${esc(name)}</option>`).join('')}
        </select>`}
      <button type="button" data-clear hidden>${t('清除筛选', 'Clear filters')}</button>
      <span class="lp-results" role="status"></span>
    </div>
    <div class="lp-grid"></div>`;
    const search = content.querySelector<HTMLInputElement>('#lobby-search')!;
    const refreshGrid = () => {
      const q = filter.q.trim().toLocaleLowerCase();
      const grid = content.querySelector<HTMLElement>('.lp-grid')!;
      grid.innerHTML = list.map(item => {
        const group = 'localProjectId' in item;
        if (group && filter.status !== 'all' && finished(item) !== (filter.status === 'done')) return '';
        if (group && filter.tag && !labels(item).includes(filter.tag)) return '';
        if (!group && filter.course) {
          const courses = projectCourses(item);
          if (filter.course === 'untagged' ? courses.length > 0 : !courses.includes(filter.course.slice(4))) return '';
        }
        if (q) {
          const matches = (g: Group) => matchesGroupDetails(q, {
            name: groupName(g), tags: g.tags, ...g.localGroupDetails,
          }, g.memberNames);
          if (group ? !matches(item) : ![item.title, ...labels(item), ...item.members]
            .some(term => term.toLocaleLowerCase().includes(q)) && !groupsOf(item.id).some(matches)) return '';
        }
        return group ? groupCard(item, project!, host.active()?.id, actor, canJoin) : projectCard(item, actor);
      }).join('');
      if (joining) updateJoinButtons();
      const count = grid.childElementCount;
      const filtered = !!(q || filter.tag || filter.course || filter.status !== 'all');
      content.querySelector<HTMLButtonElement>('[data-clear]')!.hidden = !filtered;
      content.querySelector<HTMLElement>('.lp-results')!.textContent = project ? groupResultLabel(en, count, filtered)
        : count ? t(`共 ${count} 个项目`, `${count} project${count === 1 ? '' : 's'}`)
        : q ? t(`没有找到与“${filter.q.trim()}”匹配的项目。`, `No projects match “${filter.q.trim()}”.`)
        : t('此课程下暂无项目。', 'No projects in this course.');
    };
    content.querySelectorAll<HTMLButtonElement>('.lp-tag-filter button').forEach(btn =>
      btn.setAttribute('aria-pressed', String(btn.dataset.tagPick === filter.tag)));
    const course = content.querySelector<HTMLSelectElement>('#lp-course');
    if (course) {
      course.value = filter.course;
      course.onchange = () => { filter.course = course.value; refreshGrid(); };
    }
    search.oninput = () => { filter.q = search.value; refreshGrid(); };
    refreshGrid();
  }

  async function handle(btn: HTMLButtonElement) {
    const d = btn.dataset;
    if ('retry' in d) { await refresh(Boolean(failure) && !selected); host.render(); return; }
    if ('refreshGroups' in d) {
      await refresh();
      if (app.classList.contains('lp')) {
        host.render();
        app.querySelector<HTMLButtonElement>('[data-refresh-groups], [data-retry]')?.focus();
      }
      return;
    }
    if (d.join) {
      const project = current();
      const viewer = project && boundMember(project, actor);
      if (joining || !viewer || !groupOf(d.join)) return;
      const seq = ++request;
      joining = true;
      updateJoinButtons();
      try {
        const data = await directory(groupPath(selected, d.join) + '/join', { method: 'POST', body: '{}' });
        if (seq !== request || !app.classList.contains('lp')) return;
        if (!data.workshops.some(g => g.id === d.join && g.localProjectId === selected && g.memberNames.includes(viewer))) {
          throw new Error(t('未确认加入小组，请刷新重试。', 'Could not confirm membership. Refresh and try again.'));
        }
        apply(data);
        host.render();
        showToast(t('已加入小组', 'Joined group'), 'ok');
      } finally {
        joining = false;
        updateJoinButtons();
      }
      return;
    }
    if (d.assignProject) return assignProject(d.assignProject, btn);
    if (btn.id === 'lobby-open-academy') { ++request; return host.academy(); }
    if ('projects' in d) {
      if (!canLeave()) return;
      select('');
    } else if (d.enterProject || d.projectMembers) {
      select(d.enterProject || d.projectMembers!);
      membersTab = !!d.projectMembers;
    } else if (d.expand) {
      const group = groupOf(d.expand);
      if (!group) return;
      const open = btn.getAttribute('aria-expanded') !== 'true';
      const names = group.memberNames;
      btn.setAttribute('aria-expanded', String(open));
      btn.previousElementSibling!.textContent = (open ? names : names.slice(0, 3)).join(t('、', ', ')) + (open ? '' : '…');
      btn.textContent = open ? t('收起', 'Less') : t(`${names.length} 人`, `${names.length} members`);
      return;
    } else if (d.enterWs) {
      const group = accessibleGroup(d.enterWs);
      if (!group || group.localProjectId !== selected) return;
      const seq = ++request;
      const result = await api<{workshop: Workshop}>(`/api/workshops/${encodeURIComponent(group.id)}`);
      if (seq !== request || selected !== group.localProjectId || !app.classList.contains('lp')) return;
      if (result.workshop?.id !== group.id) throw new Error(t('无法读取小组工作坊', 'Could not load this group'));
      try { sessionStorage.setItem(lastGroupKey, group.id); } catch {}
      host.setActive(result.workshop);
      await host.enter();
      return;
    } else if ('new' in d || btn.id === 'btn-lobby-new') return edit(selected ? 'group' : 'project');
    else if ('removeProject' in d && current() && !groupsOf(selected).length) return remove(current()!);
    else if (d.edit || d.remove) {
      const id = d.edit || d.remove;
      const item = selected ? groupOf(id!) : catalog.projects.find(p => p.id === id);
      if (!item) return;
      if (d.edit) return edit(selected ? 'group' : 'project', item);
      return remove(item);
    } else if (d.tab) {
      if (!canLeave()) return;
      membersTab = d.tab === 'members';
      app.scrollTop = 0;
    } else if (d.status) filter.status = d.status;
    else if (d.tagPick !== undefined) filter.tag = d.tagPick;
    else if ('clear' in d) filter = filters();
    else return;
    render();
    if (d.status || d.tagPick !== undefined) {
      const selector = d.status ? '.lp-filters' : '.lp-tag-filter';
      app.querySelector<HTMLButtonElement>(selector + ' [aria-pressed=true]')?.focus();
    }
    if ('clear' in d) app.querySelector<HTMLInputElement>('#lobby-search')?.focus();
  }

  app.addEventListener('error', event => {
    const img = event.target;
    if (img instanceof HTMLImageElement && img.matches('.lp-cover') && !img.src.startsWith('data:')) {
      img.src = (img.closest('.lp-group') ? groupArtwork : projectArtwork)(img.dataset.name || '');
    }
  }, true);

  app.addEventListener('click', event => {
    if (!app.classList.contains('lp') || !(event.target instanceof Element)) return;
    const btn = event.target.closest('button');
    if (!btn || btn.closest('.lp-roster')) return;
    btn.disabled = true;
    void handle(btn).catch(error => showToast(error.message, 'error')).finally(() => { btn.disabled = false; });
  });
  return { refresh, render, embedded, renderNavigation };
}

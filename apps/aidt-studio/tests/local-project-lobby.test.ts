// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { createLocalProjectLobby } from '../web/localProjectLobby';
import type { Workshop } from '../web/types';

const p = { id: 'p', title: '果农', members: ['林晓', 'Chris Wu'], tags: ['农业'], coverUrl: '', updatedAt: '2026-12-26' };
const group = { ...p, localProjectId: 'p', id: 'w', teamName: '走访', memberNames: ['Chris Wu'], members: 'Chris Wu',
  tags: ['访谈'], confirmedCount: 2, reportConfirmed: false };
const empty = { projects: [], workshops: [], active: null };
const by = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
const input = (selector: string, text: string) => {
  const field = document.querySelector<HTMLInputElement>(selector)!;
  field.value = text;
  field.dispatchEvent(new Event('input'));
};
function setup() {
  const api = vi.fn();
  const enter = vi.fn();
  const academy = vi.fn();
  let active: Workshop | null = null;
  const lobby = createLocalProjectLobby({
    app: document.querySelector('main')!, api, apiWithJobPoll: vi.fn(), imageSettings: () => undefined,
    engine: () => ({ port: 11434, model: 'test', lang: 'zh' }),
    active: () => active, setActive: w => { active = w; }, enter, academy, render: () => lobby.render(),
  });
  return { ...lobby, api, enter, academy, active: () => active };
}
beforeEach(() => {
  setLang('zh');
  document.body.innerHTML = '<main></main>';
  location.hash = '';
});
afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, '', location.pathname);
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

test('the organization scopes reads and writes, including creation, without local contact suggestions', async () => {
  history.replaceState(null, '', '?orgId=school');
  const view = setup();
  const created = { ...p, orgId: 'school', members: [] };
  const school = { ...empty, orgId: 'school', projects: [created, { ...created, id: 'q', members: ['Other roster'] }] };
  view.api.mockResolvedValueOnce({ ...empty, orgId: 'school' })
    .mockResolvedValueOnce({ ...school, project: created })
    .mockResolvedValueOnce(school);
  await view.refresh(true);
  view.render();
  by('#btn-lobby-new').click();
  input('#pm-title', p.title);
  input('#pm-course', '农业');
  by('#pm-submit').click();
  await vi.waitFor(() => expect(by('[data-tab=members]')).toBeTruthy());
  by('[data-tab=members]').click();
  expect(by('.lp-directory')).toBeTruthy();
  expect(by('form').textContent).not.toContain('Other roster');
  input('#pm-members', '林晓');
  by('form .primary').click();
  expect(view.api.mock.calls.map(([path]) => path)).toEqual([
    '/api/local-projects?orgId=school', '/api/local-projects?orgId=school', '/api/local-projects/p?orgId=school',
  ]);
});

test('unassigned records require explicit inspection and confirmation before assignment', async () => {
  history.replaceState(null, '', '?orgId=school');
  const view = setup();
  view.api.mockResolvedValueOnce({ ...empty, orgId: 'school', hasUnscoped: true })
    .mockResolvedValueOnce({ ...empty, projects: [p], workshops: [group] })
    .mockResolvedValueOnce({ ...empty, orgId: 'school', projects: [{ ...p, orgId: 'school' }], workshops: [group] });
  await view.refresh(true);
  view.render();
  expect(by('main').textContent).not.toContain(p.title);
  expect(view.api).toHaveBeenCalledTimes(1);
  by('.lp-unassigned summary').click();
  await vi.waitFor(() => expect(by('[data-assign-project]')).toBeTruthy());
  expect(by('.lp-unassigned span').textContent).toBe('果农 · 走访 · 2026-12-26');
  by('[data-assign-project]').click();
  by('[data-cancel]').click();
  await vi.waitFor(() => expect(by('[data-assign-project]').disabled).toBe(false));
  expect(view.api).toHaveBeenCalledTimes(2);
  by('[data-assign-project]').click();
  by('[data-ok]').click();
  await vi.waitFor(() => expect(by('[data-enter-ws]')).toBeTruthy());
  expect(view.api.mock.calls[2]).toEqual(['/api/local-projects/p?orgId=school', {
    method: 'PATCH', body: JSON.stringify({ assignUnscoped: true }),
  }]);
  expect(by('.lp-unassigned')).toBeNull();
});

test('restoring a group ignores a different organization’s last workshop and rejects a mixed refresh', async () => {
  history.replaceState(null, '', '?orgId=school#overview');
  sessionStorage.setItem('aidt-local-group:elsewhere', 'w');
  const view = setup();
  view.api.mockResolvedValueOnce({ ...empty, orgId: 'school', active: group })
    .mockResolvedValueOnce({ ...empty, orgId: 'school', projects: [{ ...p, orgId: 'elsewhere' }] });
  await view.refresh(true);
  expect(view.active()).toBeNull();
  await view.refresh();
  view.render();
  expect(by('[role=alert]').textContent).toContain('无法读取');
  expect(by('main').textContent).not.toContain(p.title);
  expect(view.api).toHaveBeenCalledTimes(2);
});

test('empty catalog creates a project before any workshop and reconciles the returned list without re-fetching', async () => {
  const view = setup();
  const created = { ...p, tags: [], courseTag: '农业', members: [] };
  view.api.mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ ...empty, project: created, projects: [created] })
    .mockResolvedValueOnce({ ...empty, project: p, projects: [p] })
    .mockResolvedValueOnce({ projects: [p], workshops: [group], workshop: group });
  await view.refresh(true);
  view.render();
  by('#lobby-open-academy').click();
  expect(view.academy).toHaveBeenCalled();
  by('#btn-lobby-new').click();
  input('#pm-title', p.title);
  input('#pm-course', '农业');
  by('#pm-submit').click();
  await vi.waitFor(() => expect(by('[data-tab=members]')).toBeTruthy());
  expect(location.hash).toBe('#project-p');
  expect(by('.lp-empty').textContent).toContain('还没有小组');
  expect(view.api).toHaveBeenCalledTimes(2);
  expect(view.api.mock.calls[1][0]).toBe('/api/local-projects');
  expect(JSON.parse(view.api.mock.calls[1][1].body)).toEqual({ title: p.title, tags: [], courseTag: '农业' });
  expect(by('.lp-header h1').textContent).toBe(p.title);
  by('[data-tab=members]').click();
  expect(by('.lp-roster').textContent).toContain('不会发送邮件邀请');
  input('#pm-members', p.members.join('，'));
  by('.lp-roster [type=submit]').click();
  await vi.waitFor(() => expect(document.querySelectorAll('.lp-person')).toHaveLength(2));
  expect(JSON.parse(view.api.mock.calls[2][1].body)).toEqual({ members: p.members, previousMembers: [] });
  by('[data-tab=groups]').click();
  by('#btn-lobby-new').click();
  input('#pm-title', group.teamName);
  by('[name=member][value="1"]').click();
  input('#pm-tag-input', '访谈');
  by('#pm-submit').click();
  await vi.waitFor(() => expect(by('[data-enter-ws]')).toBeTruthy());
  expect(view.api.mock.calls[3][0]).toBe('/api/local-projects/p/groups');
  expect(JSON.parse(view.api.mock.calls[3][1].body)).toMatchObject({ teamName: '走访', members: ['Chris Wu'], tags: ['访谈'] });
  expect(by('.lp-card .hexp-label').textContent).toBe('2/7');
  expect(view.active()).toBeNull();
  by('[data-projects]').click();
  input('#lobby-search', '走访');
  expect(by('.lp-results').textContent).toBe('共 1 个项目');
  expect(by('[data-edit]').getAttribute('aria-label')).toContain(p.title);
  expect(by('.lp-card [data-project-members]').textContent).toContain('2 位成员');
  expect(by('[data-remove]')).toBeNull();
  input('#lobby-search', '不存在');
  expect(by('.lp-card')).toBeNull();
  by('[data-clear]').click();
  expect(document.activeElement).toBe(by('#lobby-search'));
  expect(by('.lp-card')).toBeTruthy();
});

test('filters project cards by course, member and untagged status without mixing in other tags', async () => {
  const view = setup();
  const project = { ...p, courseTag: '设计 <B>' };
  const other = { ...p, id: 'q', title: '未分类', tags: [project.courseTag], members: [] };
  view.api.mockResolvedValueOnce({ ...empty, projects: [project, other], workshops: [group] });
  await view.refresh();
  view.render();
  const course = document.querySelector<HTMLSelectElement>('#lp-course')!;
  const filter = (value: string) => {
    course.value = value;
    course.dispatchEvent(new Event('change'));
  };
  expect([...course.options].map(option => option.text)).toEqual(['全部课程', '未设置课程', project.courseTag]);
  expect(by('.lp-course').textContent).toBe(project.courseTag);
  expect(by('.lp-results').textContent).toBe('共 2 个项目');
  filter('untagged');
  expect(by('[data-enter-project=p]')).toBeNull();
  expect(by('[data-enter-project=q]')).toBeTruthy();
  input('#lobby-search', 'Chris');
  expect(by('.lp-card')).toBeNull();
  filter('tag:' + project.courseTag);
  expect(by('.lp-results').textContent).toBe('共 1 个项目');
  by('[data-clear]').click();
  expect(by('.lp-results').textContent).toBe('共 2 个项目');
  expect(by('#lp-course').value).toBe('');
  expect(view.api).toHaveBeenCalledTimes(1);
});

test('groups share one project header and report the visible count in the filter toolbar', async () => {
  const view = setup();
  view.api.mockResolvedValueOnce({ ...empty, projects: [p], workshops: [group, { ...group, id: 'w2', teamName: '采摘' }] });
  await view.refresh();
  view.render();
  by('[data-enter-project=p]').click();
  expect(document.querySelectorAll('.lp-header')).toHaveLength(1);
  expect(by('.lp-header #btn-lobby-new').textContent).toContain('新建小组');
  expect(by('.lp-toolbar [role=status]').textContent).toBe('共 2 个小组');
  input('#lobby-search', '采摘');
  expect(by('.lp-results').textContent).toBe('找到 1 个小组');
  by('[data-clear]').click();
  expect(by('.lp-results').textContent).toBe('共 2 个小组');
  by('[data-tab=members]').click();
  expect(by('#btn-lobby-new')).toBeNull();
});

test('member footer opens the correct roster, survives reload and stays independent of edit and open', async () => {
  const view = setup();
  const catalog = { ...empty, projects: [p], workshops: [group] };
  view.api.mockResolvedValueOnce(catalog);
  await view.refresh();
  view.render();
  by('[data-edit=p]').click();
  expect(by('#pm-title').value).toBe(p.title);
  expect(location.hash).toBe('#lobby');
  by('[data-pm-close]').click();
  by('[data-project-members=p]').click();
  expect(by('[data-tab=members]').getAttribute('aria-pressed')).toBe('true');
  expect(by('.lp-roster').textContent).toContain('Chris Wu');
  expect(location.hash).toBe('#project-p?members=1');
  document.body.innerHTML = '<main></main>';
  const reopened = setup();
  reopened.api.mockResolvedValueOnce(catalog);
  await reopened.refresh(true);
  reopened.render();
  expect(by('.lp-roster').textContent).toContain('Chris Wu');
  by('[data-projects]').click();
  by('[data-enter-project=p]').click();
  expect(by('.lp-roster')).toBeNull();
  expect(by('[data-enter-ws=w]')).toBeTruthy();
  expect(location.hash).toBe('#project-p');
});

test('retry of a failed local read restores the requested empty project using only GET', async () => {
  location.hash = 'project-p';
  const view = setup();
  view.api.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce({ ...empty, projects: [p] });
  await view.refresh(true);
  view.render();
  expect(by('[role=alert]').textContent).toBe('busy');
  by('[data-retry]').click();
  await vi.waitFor(() => expect(by('.lp-heading h1')?.textContent).toBe('果农'));
  expect(view.api.mock.calls).toEqual([['/api/local-projects'], ['/api/local-projects']]);
});

test('late group reads cannot replace the selected workshop, and deep links restore its ID', async () => {
  const view = setup();
  const second = { ...group, id: 'w2', teamName: '观察' };
  const catalog = { projects: [p], workshops: [group, second], active: group };
  let resolveFirst!: (data: unknown) => void;
  view.api.mockResolvedValueOnce(catalog)
    .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
    .mockResolvedValueOnce({ workshop: second });
  await view.refresh(true);
  view.render();
  by('[data-enter-project]').click();
  by('[data-enter-ws=w]').click();
  by('[data-enter-ws=w2]').click();
  await vi.waitFor(() => expect(view.active()?.id).toBe('w2'));
  resolveFirst({ workshop: group });
  await Promise.resolve();
  expect(view.enter).toHaveBeenCalledTimes(1);
  expect(view.active()?.id).toBe('w2');
  location.hash = 'overview';
  const restored = setup();
  restored.api.mockResolvedValueOnce(catalog).mockResolvedValueOnce({ workshop: second });
  await restored.refresh(true);
  expect(restored.active()?.id).toBe('w2');
});

test('studio retries a failed capability check without creating an implicit workshop', async () => {
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  vi.stubGlobal('parent', { postMessage: vi.fn() });
  vi.stubGlobal('scrollTo', vi.fn());
  location.hash = 'lobby';
  const fetcher = vi.fn(async (url: string) => Response.json(url.endsWith('/local-projects')
    ? empty : { ok: true, localProjects: true, models: [] }));
  fetcher.mockRejectedValueOnce(new Error('unavailable'));
  vi.stubGlobal('fetch', fetcher);
  await import('../web/main');
  await vi.waitFor(() => expect(by('[role=alert]')).toBeTruthy());
  by('#app button').click();
  await vi.waitFor(() => expect(by('#btn-lobby-new')?.textContent).toContain('新建项目'));
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/workshops'))).toHaveLength(0);
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/local-projects'))).toHaveLength(1);
}, 20000);

test('pastes a spreadsheet roster, supports removing a chip and selecting saved local names, and keeps failed additions editable', async () => {
  const view = setup();
  const other = { ...p, id: 'q', members: ['Alex Lee', '张三', '<img src=x>'] };
  view.api.mockResolvedValueOnce({ projects: [p, other], workshops: [] })
    .mockRejectedValueOnce(new Error('需要刷新名单'));
  await view.refresh(true);
  view.render();
  by('[data-enter-project=p]').click();
  by('[data-tab=members]').click();
  const paste = Object.assign(new Event('paste', { cancelable: true }), {
    clipboardData: { getData: () => '李四\tAda Lovelace\r\n李四\tJean Grey' },
  });
  by('#pm-members').dispatchEvent(paste);
  expect(paste.defaultPrevented).toBe(true);
  expect(document.querySelectorAll('.pm-tag')).toHaveLength(3);
  by('.pm-tag button').click();
  input('#pm-members', "O'Brien");
  input('.lp-roster input[type=search]', 'alex');
  expect(document.querySelectorAll('.lp-contacts label:not([hidden])')).toHaveLength(1);
  expect(by('.lp-contacts img')).toBeNull();
  by('.lp-contacts input').click();
  by('.lp-roster [type=submit]').click();
  await vi.waitFor(() => expect(by('.lp-roster form [role=alert]').textContent).toContain('需要刷新名单'));
  expect(view.api.mock.calls[1][0]).toBe('/api/local-projects/p');
  expect(JSON.parse(view.api.mock.calls[1][1].body)).toEqual({
    members: [...p.members, 'Ada Lovelace', 'Jean Grey', "O'Brien", 'Alex Lee'], previousMembers: p.members,
  });
  expect(document.querySelectorAll('.pm-tag')).toHaveLength(3);
});

test('assigns a group, confirms removal, and refreshes only the selected project roster', async () => {
  const view = setup();
  const second = { ...group, id: 'w2', teamName: '二组', memberNames: [] };
  const before = { projects: [p], workshops: [group, second] };
  const assigned = { ...second, memberNames: ['林晓'] };
  const removed = { projects: [{ ...p, members: ['Chris Wu'] }], workshops: [group, second] };
  view.api.mockResolvedValueOnce(before)
    .mockResolvedValueOnce({ projects: [p], workshops: [group, assigned] })
    .mockResolvedValueOnce({ projects: [p], workshops: [group, assigned] })
    .mockResolvedValueOnce(removed)
    .mockResolvedValueOnce(before);
  await view.refresh(true);
  view.render();
  by('[data-enter-project=p]').click();
  by('[data-tab=members]').click();
  by('[data-assign]').click();
  const selector = document.querySelector<HTMLSelectElement>('.lp-assign select')!;
  selector.selectedIndex = 1;
  selector.dispatchEvent(new Event('change'));
  expect(by('.lp-assign input[value="1"]').disabled).toBe(true);
  by('.lp-assign input[value="0"]').click();
  by('.lp-assign [type=submit]').click();
  await vi.waitFor(() => expect(by('.lp-assign')).toBeNull());
  expect(view.api.mock.calls[1][0]).toBe('/api/local-projects/p/groups/w2');
  expect(JSON.parse(view.api.mock.calls[1][1].body)).toEqual({ members: ['林晓'], previousMembers: [] });
  expect(by('.lp-person').textContent).toContain('二组');
  by('[data-remove-person="0"]').click();
  by('.lp-confirm .ghost').click();
  expect(view.api).toHaveBeenCalledTimes(2);
  by('[data-remove-person="0"]').click();
  by('.lp-confirm .danger').click();
  await vi.waitFor(() => expect(document.querySelectorAll('.lp-person')).toHaveLength(1));
  expect(view.api.mock.calls[2]).toEqual(['/api/local-projects']);
  expect(JSON.parse(view.api.mock.calls[3][1].body)).toEqual({ removeMember: '林晓', previousMembers: p.members });
  by('[data-refresh]').click();
  await vi.waitFor(() => expect(document.querySelectorAll('.lp-person')).toHaveLength(2));
  expect(view.api.mock.calls[4]).toEqual(['/api/local-projects']);
});

async function openRoster(workshops = [group]) {
  const view = setup();
  const other = { ...p, id: 'q', members: ['Alice', 'Leo'] };
  const catalog = { projects: [p, other], workshops };
  view.api.mockResolvedValueOnce(catalog);
  await view.refresh(true);
  view.render();
  by('[data-enter-project=p]').click();
  by('[data-tab=members]').click();
  return { api: view.api, catalog };
}

test('a pasted name column stays separate from both sides of an uncommitted name selection', async () => {
  const { api, catalog } = await openRoster();
  api.mockResolvedValueOnce(catalog);
  input('#pm-members', '张三替换陈六');
  const field = document.querySelector<HTMLInputElement>('#pm-members')!;
  field.setSelectionRange(2, 4);
  field.dispatchEvent(Object.assign(new Event('paste', { cancelable: true }), {
    clipboardData: { getData: () => 'ID\t姓名\n1\t李四\n2\t王五' },
  }));
  by('form .primary').click();
  expect(JSON.parse(api.mock.calls[1][1].body).members).toEqual([...p.members, '张三', '李四', '王五', '陈六']);
});

test('history navigation switches between members, groups and the scoped list without reloading', async () => {
  const { api } = await openRoster();
  const move = (hash: string) => {
    history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  move('#project-p');
  expect(by('[data-tab=groups]').getAttribute('aria-pressed')).toBe('true');
  move('#lobby');
  expect(by('.lp-results').textContent).toBe('共 2 个项目');
  move('#project-q?members=1');
  expect(by('.lp-person').textContent).toContain('Alice');
  move('#project-unknown?members=1');
  expect(location.hash).toBe('#project-q?members=1');
  expect(api).toHaveBeenCalledTimes(1);
});

test('returning while a save is pending cannot leave a stale member count on the card', async () => {
  const { api, catalog } = await openRoster();
  let finish!: (value: typeof catalog) => void;
  api.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  input('#pm-members', '王敏');
  by('form .primary').click();
  by('[data-projects]').click();
  expect(by('.lp-roster')).toBeTruthy();
  finish({ ...catalog, projects: [{ ...p, members: [...p.members, '王敏'] }] });
  await vi.waitFor(() => expect(by('.lp-receipt').textContent).toContain('王敏'));
  by('[data-projects]').click();
  expect(by('.lp-summary').textContent).toContain('3 位成员');
});

test('remounting a roster cannot repeat a pending addition and keeps the draft after failure', async () => {
  const { api, catalog } = await openRoster();
  let reject!: (e: Error) => void;
  api.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  input('#pm-members', '王敏');
  by('form .primary').click();
  by('[data-tab=groups]').click();
  by('[data-tab=members]').click();
  expect(by('.lp-roster').disabled).toBe(true);
  by('form .primary').click();
  expect(api).toHaveBeenCalledTimes(2);
  reject(new Error('断网'));
  await vi.waitFor(() => expect(by('.lp-roster').textContent).toContain('断网'));
  expect(by('.lp-roster').disabled).toBe(false);
  expect(by('.pm-tag').textContent).toContain('王敏');
  api.mockResolvedValueOnce({ ...catalog, projects: [{ ...p, members: [...p.members, '王敏'] }, catalog.projects[1]] });
  by('form .primary').click();
  await vi.waitFor(() => expect(document.querySelectorAll('.lp-person')).toHaveLength(3));
  expect(by('.lp-roster').disabled).toBe(false);
  expect(by('.pm-tag')).toBeNull();
  expect(api).toHaveBeenCalledTimes(3);
});

test('a change of group alone invalidates the removal confirmation without issuing a PATCH', async () => {
  const { api, catalog } = await openRoster();
  by('[data-remove-person="0"]').click();
  api.mockResolvedValueOnce({ ...catalog, workshops: [group, { ...group, id: 'w2', teamName: '观察组', memberNames: ['林晓'] }] });
  by('.lp-confirm .danger').click();
  await vi.waitFor(() => expect(by('.lp-roster [role=alert]').textContent).toContain('刷新后重新确认'));
  expect(api.mock.calls).toEqual([['/api/local-projects'], ['/api/local-projects']]);
  expect(document.querySelectorAll('.lp-person')).toHaveLength(2);
});

test('matches names and groups, intersects with unassigned, and identifies the last member on removal', async () => {
  const { api } = await openRoster();
  const visible = () => [...document.querySelectorAll('.lp-person:not([hidden])')].map(el => el.textContent);
  input('#member-query', '  chriS ');
  expect(visible()).toEqual([expect.stringContaining('Chris Wu')]);
  input('#member-query', '走访');
  expect(visible()).toHaveLength(1);
  by('[data-remove-person="1"]').click();
  expect(by('.lp-confirm p').textContent).toContain('“走访”将变为空组');
  by('[data-unassigned]').click();
  expect(by('.lp-confirm')).toBeNull();
  expect(visible()).toHaveLength(0);
  expect(by('.lp-member-tools p').textContent).toContain('没有匹配');
  input('#member-query', '');
  expect(visible()).toEqual([expect.stringContaining('林晓')]);
  by('[data-remove-person="0"]').click();
  expect(by('.lp-confirm p').textContent).not.toContain('退出');
  expect(api).toHaveBeenCalledTimes(1);
});

test.each(['姓名', 'Full Name'])('pastes only the %s column and reports duplicate and existing names', async header => {
  const { api, catalog } = await openRoster();
  api.mockResolvedValueOnce(catalog);
  by('#pm-members').dispatchEvent(Object.assign(new Event('paste', { cancelable: true }), {
    clipboardData: { getData: () => ['ID\t' + header + '\tEmail', '1\tAlex Li\ta@test', '2\t林晓\tl@test', '3\tAlex Li\t'].join('\r\n') },
  }));
  expect(document.querySelectorAll('.pm-tag')).toHaveLength(1);
  expect(by('#member-pending').textContent).toContain('待添加 1 人 · 跳过 2');
  by('.lp-contacts input').click();
  expect(by('#member-pending').textContent).toContain('待添加 2 人');
  by('form .primary').click();
  expect(JSON.parse(api.mock.calls[1][1].body).members).toEqual([...p.members, 'Alex Li', 'Alice']);
});

test('keeps drafts local to each project across refresh, ignores contact search Enter and reconciles accepted additions', async () => {
  const { api, catalog } = await openRoster();
  api.mockResolvedValueOnce(catalog)
    .mockResolvedValueOnce({ ...catalog, projects: [{ ...p, members: [...p.members, 'Jess', 'Alice'] }, catalog.projects[1]] });
  by('.lp-contacts input').click();
  input('#pm-members', 'Jess');
  input('form input[type=search]', 'Leo');
  const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
  by('form input[type=search]').dispatchEvent(enter);
  expect(enter.defaultPrevented).toBe(true);
  expect(api).toHaveBeenCalledTimes(1);
  by('[data-refresh]').click();
  await vi.waitFor(() => expect(by('.lp-roster').disabled).toBe(false));
  expect(by('#pm-members').value).toBe('Jess');
  expect(by('.lp-contacts input:checked')).toBeTruthy();
  by('[data-projects]').click();
  by('[data-enter-project=q]').click();
  by('[data-tab=members]').click();
  expect(by('#pm-members').value).toBe('');
  expect(by('.lp-contacts input:checked')).toBeNull();
  by('[data-projects]').click();
  by('[data-enter-project=p]').click();
  by('[data-tab=members]').click();
  by('form .primary').click();
  await vi.waitFor(() => expect(document.querySelectorAll('.lp-person')).toHaveLength(4));
  expect(by('.pm-tag')).toBeNull();
  expect(by('#pm-members').value).toBe('');
  expect(by('.lp-contacts input:checked')).toBeNull();
});

test('reviews assignment differences, ignores unchanged saves and protects selection on group switch and Escape', async () => {
  const { api } = await openRoster([group, { ...group, id: 'w2', teamName: '二组', memberNames: [] }]);
  by('[data-assign]').click();
  const selector = document.querySelector<HTMLSelectElement>('.lp-assign select')!;
  const change = () => {
    selector.selectedIndex = 1;
    selector.dispatchEvent(new Event('change'));
  };
  const save = by('.lp-assign [type=submit]');
  const first = by('.lp-assign input[value="0"]');
  expect(save.disabled).toBe(true);
  first.click();
  expect(save.disabled).toBe(false);
  first.click();
  expect(save.disabled).toBe(true);
  first.click();
  by('.lp-assign input[value="1"]').click();
  expect(by('.lp-assign [role=status]').textContent).toContain('加入：林晓 · 移出：Chris Wu');
  change();
  expect(selector.selectedIndex).toBe(0);
  by('[data-keep]').click();
  expect(first.matches(':checked')).toBe(true);
  by('.lp-assign').dispatchEvent(new Event('cancel', { cancelable: true }));
  expect(by('.lp-assign form').hidden).toBe(true);
  by('[data-keep]').click();
  change();
  by('[data-discard]').click();
  expect(selector.selectedIndex).toBe(1);
  expect(save.disabled).toBe(true);
  expect(by('.lp-assign input:checked')).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
});

test('keeps assigned edits after a failed save and prevents writes while the roster is stale', async () => {
  const { api } = await openRoster([group, { ...group, id: 'w2', teamName: '二组', memberNames: ['Missing'] }]);
  api.mockRejectedValueOnce(new Error('网络错误'));
  by('[data-assign]').click();
  by('.lp-assign input[value="0"]').click();
  const save = by('.lp-assign [type=submit]');
  save.click();
  await vi.waitFor(() => expect(by('.lp-assign form [role=alert]').textContent).toContain('网络错误'));
  expect(save.disabled).toBe(false);
  expect(by('.lp-assign input[value="0"]:checked')).toBeTruthy();
  const selector = document.querySelector<HTMLSelectElement>('.lp-assign select')!;
  selector.selectedIndex = 1;
  selector.dispatchEvent(new Event('change'));
  by('[data-discard]').click();
  expect(save.disabled).toBe(true);
  expect(by('.lp-assign fieldset').disabled).toBe(true);
  expect(by('.lp-assign form [role=alert]').textContent).toContain('刷新');
});

test('the group header refreshes without losing filters and links managers to this roster', async () => {
  const view = setup();
  const data = { ...empty, projects: [p], workshops: [group] };
  view.api.mockResolvedValueOnce(data).mockResolvedValueOnce({
    ...data, workshops: [group, { ...group, id: 'w2', teamName: '第二组' }],
  });
  await view.refresh();
  view.render();
  by('[data-enter-project=p]').click();
  input('#lobby-search', '走访');
  by('.lp-header [data-refresh-groups]').click();
  await vi.waitFor(() => expect(view.api).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(document.querySelectorAll('.lp-group')).toHaveLength(1));
  expect(by('#lobby-search').value).toBe('走访');
  by('[data-clear]').click();
  expect(document.querySelectorAll('.lp-group')).toHaveLength(2);
  by('.lp-header [data-tab=members]').click();
  expect(location.hash).toBe('#project-p?members=1');
  expect(by('.lp-header [data-refresh-groups]')).toBeNull();
  expect(by('.lp-roster')).toBeTruthy();
});

test('group card distinguishes membership from recently opened, and retains keyboard focus after filtering', async () => {
  const view = setup();
  const project = { ...p, roles: { founder: '林晓', admins: [], accounts: { 'Chris Wu': 'device' } } };
  view.api.mockResolvedValueOnce({ ...empty, projects: [project], workshops: [group] });
  await view.refresh();
  view.render();
  by('[data-enter-project=p]').click();
  expect(by('.lp-header [data-tab=members]')).toBeNull();
  expect(by('.lp-badge').textContent).toBe('我的小组');
  by('.lp-group [data-tag-pick]').click();
  expect(document.activeElement).toBe(by('.lp-tag-filter [aria-pressed=true]'));
  by('[data-status=done]').click();
  expect(document.activeElement).toBe(by('[data-status=done]'));
  expect(by('.lp-results').textContent).toBe('没有符合条件的结果');
  by('[data-clear]').click();
  expect(by('.lp-group time').getAttribute('datetime')).toBe(group.updatedAt);
});

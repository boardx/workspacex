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
  location.hash = '';
  sessionStorage.clear();
  vi.unstubAllGlobals();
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
  expect(by('.lp-heading .lp-tags').textContent).toContain('#农业');
  by('[data-tab=members]').click();
  expect(by('.lp-roster').textContent).toContain('不会发送邮件邀请');
  input('#pm-members', p.members.join('，'));
  by('.lp-roster [type=submit]').click();
  await vi.waitFor(() => expect(document.querySelectorAll('.lp-person')).toHaveLength(2));
  expect(JSON.parse(view.api.mock.calls[2][1].body)).toEqual({ members: p.members, previousMembers: [] });
  by('#btn-lobby-new').click();
  input('#pm-title', group.teamName);
  by('[name=member][value="1"]').click();
  input('#pm-tag-input', '访谈');
  by('#pm-submit').click();
  await vi.waitFor(() => expect(by('[data-enter-ws]')).toBeTruthy());
  expect(view.api.mock.calls[3][0]).toBe('/api/local-projects/p/groups');
  expect(JSON.parse(view.api.mock.calls[3][1].body)).toMatchObject({ teamName: '走访', members: ['Chris Wu'], tags: ['访谈'] });
  expect(by('.lp-card').textContent).toContain('2 / 7');
  expect(view.active()).toBeNull();
  by('[data-projects]').click();
  input('#lobby-search', '走访');
  expect(by('.lp-results [role=status]').textContent).toContain('1');
  expect(by('[data-edit]').getAttribute('aria-label')).toContain(p.title);
  expect(by('.lp-card').textContent).toContain('1 个小组');
  expect(by('[data-remove]')).toBeNull();
  input('#lobby-search', '不存在');
  expect(by('.lp-card')).toBeNull();
  by('[data-clear]').click();
  expect(document.activeElement).toBe(by('#lobby-search'));
  expect(by('.lp-card')).toBeTruthy();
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
  expect(JSON.parse(view.api.mock.calls[2][1].body)).toEqual({ removeMember: '林晓', previousMembers: p.members });
  by('[data-refresh]').click();
  await vi.waitFor(() => expect(document.querySelectorAll('.lp-person')).toHaveLength(2));
  expect(view.api.mock.calls[3]).toEqual(['/api/local-projects']);
});

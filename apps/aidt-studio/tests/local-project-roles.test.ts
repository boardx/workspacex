// @vitest-environment jsdom
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { createLocalProjectLobby } from '../web/localProjectLobby';
import { renderLocalProjectMembers } from '../web/localProjectMembers';
import type { ProjectRoles } from '../web/localProjectRoles';

const founder = 'a'.repeat(64), admin = 'b'.repeat(64), member = 'c'.repeat(64);
const members = ['同学', '小组长', '老师'];
const roles: ProjectRoles = { founder: '老师', admins: ['小组长'], accounts: { 老师: founder, 小组长: admin, 同学: member } };
const groups = [{ id: 'g', name: '果农', members: ['老师', '同学'] }];
const by = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
const rows = () => Array.from(document.querySelectorAll('.lp-person'));
const host = vi.fn();
const reply = (data: unknown, index = 0) => (host.mock.calls[index][2][0] as MessagePort).postMessage(data);

function render(key: string, projectRoles?: ProjectRoles) {
  const update = vi.fn(async () => {});
  const draft = { names: [], contacts: [], text: '' };
  renderLocalProjectMembers(document.body, {
    draft, organization: true, actor: { key, name: '老师' }, members, groups, contacts: [],
    roles: projectRoles, refresh: vi.fn(), assign: vi.fn(), update,
  });
  return update;
}

beforeEach(() => {
  setLang('zh', { notifyParent: false });
  vi.stubGlobal('parent', { postMessage: host });
  vi.stubGlobal('MessageChannel', MessageChannel);
});

afterEach(() => {
  for (const [, , ports] of host.mock.calls) ports[0].close();
  host.mockClear();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  sessionStorage.removeItem('aidt-local-group:school');
  history.replaceState(null, '', location.pathname);
});

test('old projects wait for explicit confirmation even when the account name matches the last person', async () => {
  const update = render(founder);
  expect(by('[data-role]')).toBeNull();
  expect(by('[data-remove-person]')).toBeNull();
  expect(by('.lp-founder select').value).toBe('老师');
  by('[data-founder]').click();
  by('[data-cancel]').click();
  await Promise.resolve();
  expect(update).not.toHaveBeenCalled();
  by('[data-founder]').click();
  by('[data-ok]').click();
  await vi.waitFor(() => expect(update).toHaveBeenCalledWith({ founder: '老师' }));
});

test('founder appears first, cannot be removed or demoted, can promote and demote linked accounts', async () => {
  const update = render(founder, roles);
  expect(rows().map(row => row.querySelector('.lp-role')!.textContent)).toEqual(['创始人', '成员', '管理员']);
  expect(rows()[0].querySelector('button')).toBeNull();
  by('[aria-label="将同学设为管理员"]').click();
  expect(update).toHaveBeenCalledWith({ roleChange: { name: '同学', role: 'admin', previousRole: 'member' } });
  await vi.waitFor(() => expect(by('fieldset').disabled).toBe(false));
  by('[aria-label="将小组长设为成员"]').click();
  expect(update).toHaveBeenLastCalledWith({ roleChange: { name: '小组长', role: 'member', previousRole: 'admin' } });
  expect(members[0]).toBe('同学');
});

test('an administrator can manage ordinary members only, including within group assignment', () => {
  render(admin, roles);
  expect(by('[data-role]')).toBeNull();
  expect(by('form')).toBeTruthy();
  expect(document.querySelectorAll('[data-remove-person]')).toHaveLength(1);
  expect(by('[aria-label="移除 同学"]')).toBeTruthy();
  by('[data-assign]').click();
  const checks = Array.from(document.querySelectorAll<HTMLInputElement>('dialog [name=member]'));
  expect(checks.map(check => [check.checked, check.disabled])).toEqual([[true, false], [false, true], [true, true]]);
});

test.each([member, 'd'.repeat(64)])('same display name does not grant founder permissions to %s', key => {
  render(key, roles);
  expect(rows()).toHaveLength(3);
  expect(by('[data-refresh]')).toBeTruthy();
  expect(by('[data-role], [data-assign], [data-remove-person], form, [data-founder]')).toBeNull();
  expect(host).not.toHaveBeenCalled();
});

test('legacy namesakes need a choice before promotion and only the selected account key is saved', async () => {
  const update = render(founder, { ...roles, accounts: { 老师: founder } });
  const directory = { orgName: '学校', members: [member, admin].map((userId, i) =>
    ({ displayName: '同学', userId, email: 'user' + i + '@example.org' })) };
  reply(directory);
  by('[aria-label="将同学设为管理员"]').click();
  reply(directory, 1);
  await vi.waitFor(() => expect(by('[data-bind]')?.disabled).toBe(true));
  const select = by('.lp-confirm select');
  select.value = '1';
  select.dispatchEvent(new Event('change'));
  by('[data-bind]').click();
  expect(update).toHaveBeenCalledWith({ roleChange: { name: '同学', role: 'admin', previousRole: 'member', accountKey: admin } });
});

test('new organization projects use the host identity and opaque account key, with no email or bearer', async () => {
  history.replaceState(null, '', '?orgId=school');
  vi.stubGlobal('frameElement', Object.assign(document.createElement('iframe'), { name: 'host' }));
  window.frameElement!.setAttribute('data-local-directory', 'true');
  const data = { orgId: 'school', projects: [], workshops: [] };
  const api = vi.fn().mockResolvedValue(data);
  const lobby = createLocalProjectLobby({
    app: document.body.appendChild(document.createElement('main')), api, apiWithJobPoll: vi.fn(), imageSettings: () => undefined,
    engine: () => ({ model: 'test', port: 11434, lang: 'zh' }), active: () => null,
    setActive: vi.fn(), enter: vi.fn(), academy: vi.fn(), render: vi.fn(),
  });
  const initial = lobby.refresh(true);
  expect(host.mock.calls[0][0]).toEqual({ type: 'wsx:aidt-local-actor', orgId: 'school' });
  reply({ orgId: 'school', name: 'Teacher@example.org', key: founder });
  await initial;
  lobby.render();
  by('#btn-lobby-new').click();
  by('#pm-title').value = '测试';
  by('#pm-title').dispatchEvent(new Event('input'));
  by('#pm-submit').click();
  await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  const [url, init] = api.mock.calls[1];
  expect(url).toBe('/api/local-projects?orgId=school');
  expect(init.headers).toEqual({ 'Content-Type': 'application/json', 'x-aidt-local-actor': founder });
  expect(JSON.parse(init.body).founder).toBe('Teacher');
  expect(init.body).not.toContain('@');
});

test('founder can link an existing name to an account without granting administrator privileges', async () => {
  const update = render(founder, { ...roles, accounts: { 老师: founder, 小组长: admin } });
  const directory = { orgName: '学校', members: [
    { userId: member, displayName: '同学', email: 'student@example.org' },
    { userId: admin, displayName: '小组长', email: 'lead@example.org' },
  ] };
  reply(directory);
  expect(document.querySelectorAll('[data-link-member]')).toHaveLength(1);
  by('[data-link-member]').click();
  reply(directory, 1);
  await vi.waitFor(() => expect(by('[data-bind]')?.textContent).toBe('确认关联'));
  expect(by('.lp-confirm select').textContent).not.toContain('小组长');
  by('[data-bind]').click();
  expect(update).toHaveBeenCalledWith({ linkMember: { name: '同学', key: member } });
});

async function memberLobby(hash = '', key = member) {
  history.replaceState(null, '', '?orgId=school' + hash);
  const frame = document.createElement('iframe');
  frame.setAttribute('data-local-directory', 'true');
  vi.stubGlobal('frameElement', frame);
  const project = { id: 'p', orgId: 'school', title: '校园', roles, members, tags: [] };
  const group = { id: 'g', localProjectId: 'p', teamName: '体验', memberNames: ['老师'], confirmedCount: 0, tags: [] };
  const data = { orgId: 'school', projects: [project], workshops: [group, { ...group, id: 'g2', memberNames: [] }], active: group };
  const joined = { ...data, workshops: [{ ...group, memberNames: ['老师', '同学'] }, data.workshops[1]] };
  const api = vi.fn().mockResolvedValueOnce(data);
  if (hash) api.mockResolvedValueOnce({ workshop: data.workshops[1] });
  const setActive = vi.fn();
  const lobby = createLocalProjectLobby({
    app: document.body.appendChild(document.createElement('main')), api, apiWithJobPoll: vi.fn(), imageSettings: () => undefined,
    engine: () => ({ model: 'test', port: 11434, lang: 'zh' }), active: () => null,
    setActive, enter: vi.fn(), academy: vi.fn(), render: () => lobby.render(),
  });
  const refresh = lobby.refresh(true);
  reply({ orgId: 'school', name: '同学', key });
  await refresh;
  lobby.render();
  by('[data-enter-project]')?.click();
  return { api, joined, setActive };
}

test('a bound member joins as themselves, then the directory shows membership and no more join actions', async () => {
  const { api, joined } = await memberLobby();
  api.mockResolvedValueOnce(joined);
  expect(by('[data-edit]')).toBeNull();
  expect(by('[data-enter-ws]')).toBeNull();
  by('[data-join=g]').click();
  await vi.waitFor(() => expect(by('[data-join]')).toBeNull());
  expect(api.mock.calls[1]).toEqual(['/api/local-projects/p/groups/g/join?orgId=school', {
    method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', 'x-aidt-local-actor': member },
  }]);
  expect(by('[data-mine=true] .lp-badge').textContent).toBe('我的小组');
  expect(by('[data-edit=g]')).toBeTruthy();
  expect(by('[data-edit=g2]')).toBeNull();
  expect(by('[data-enter-ws=g]')).toBeTruthy();
  expect(by('[data-enter-ws=g2]')).toBeNull();
  expect(by('main').textContent).toContain('仅本组成员可进入');
});

test('a pending join prevents another join and refresh even after a filter redraw', async () => {
  const { api, joined } = await memberLobby();
  let finish!: (response: typeof joined) => void;
  api.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  by('[data-join=g]').click();
  by('[data-status=active]').click();
  expect(by('[data-join=g2]').disabled).toBe(true);
  expect(by('[data-refresh-groups]').disabled).toBe(true);
  by('[data-join=g2]').click();
  expect(api).toHaveBeenCalledTimes(2);
  finish(joined);
  await vi.waitFor(() => expect(by('[data-enter-ws=g]')).toBeTruthy());
  expect(by('[data-refresh-groups]').disabled).toBe(false);
});

test('join failures release other group actions', async () => {
  const { api } = await memberLobby();
  api.mockRejectedValueOnce(new Error('名单已变更'));
  by('[data-join=g]').click();
  await vi.waitFor(() => expect(by('[data-join=g]').disabled).toBe(false));
  expect(by('[data-join=g2]').disabled).toBe(false);
  expect(by('[data-refresh-groups]').disabled).toBe(false);
});

test.each(['#overview', '#step-1', '#review'])('a bound member cannot resume another group via %s', async hash => {
  if (hash === '#step-1') sessionStorage.setItem('aidt-local-group:school', 'g2');
  const { api, setActive } = await memberLobby(hash);
  expect(setActive).toHaveBeenCalledWith(null);
  expect(setActive).not.toHaveBeenCalledWith(expect.objectContaining({ id: expect.any(String) }));
  expect(api).toHaveBeenCalledTimes(1);
  expect(by('[data-join=g2]')).toBeTruthy();
});

test('the directory still lets the project founder resume another group', async () => {
  sessionStorage.setItem('aidt-local-group:school', 'g2');
  const { setActive } = await memberLobby('#overview', founder);
  expect(setActive).toHaveBeenCalledWith(expect.objectContaining({ id: 'g2' }));
});

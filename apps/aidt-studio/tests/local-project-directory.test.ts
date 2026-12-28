// @vitest-environment jsdom
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { renderLocalProjectMembers, type MemberDraft } from '../web/localProjectMembers';

const postMessage = vi.fn();
const update = vi.fn(async () => {});
const ada = { userId: 'u1', displayName: 'Ada Chen', email: 'ada@example.test' };
const lin = { userId: 'u2', displayName: '林晓', email: '' };
const directory = { orgName: '设计团队', members: [ada, lin] };
const find = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
const checks = () => [...document.querySelectorAll<HTMLInputElement>('.lp-contacts [type=checkbox]')];
const input = (selector: string, text: string) => {
  const field = find(selector);
  field.value = text;
  field.dispatchEvent(new Event('input'));
};
const port = (index = 0): MessagePort => postMessage.mock.calls[index][2][0];
function mount(draft: MemberDraft = { names: [], text: '', contacts: [] }, organization = true) {
  renderLocalProjectMembers(document.body, {
    organization, draft, members: ['已有'], contacts: ['本机历史'], groups: [],
    refresh: vi.fn(), assign: vi.fn(), update,
  });
  return draft;
}

beforeEach(() => {
  setLang('zh', { notifyParent: false });
  vi.stubGlobal('parent', { postMessage });
  vi.stubGlobal('MessageChannel', MessageChannel);
});
afterEach(() => {
  for (const [, , ports] of postMessage.mock.calls) ports[0].close();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.useRealTimers();
  document.body.replaceChildren();
});

test('loads only the embedded organization, searches by name or email, and adds only roster names', async () => {
  mount();
  expect(postMessage).toHaveBeenCalledWith({ type: 'wsx:aidt-org-members' }, location.origin, [port()]);
  expect(find('.lp-directory').textContent).toContain('正在加载');
  input('#pm-members', '手动录入');
  port().postMessage({
    orgName: '<img src=x>',
    members: [ada, lin, { userId: 'u3', displayName: '已有', email: '' },
      { userId: 'u4', displayName: '<img src=x>', email: 'other@example.test' }],
  });
  await vi.waitFor(() => expect(checks()).toHaveLength(3));
  expect(find('.lp-directory').textContent).toContain('<img src=x>');
  expect(find('img')).toBeNull();
  expect(document.body.textContent).not.toContain('本机历史');
  const search = '.lp-directory [type=search]';
  input(search, 'ADA@');
  expect(find('.lp-contacts > div:not([hidden])').textContent).toContain('Ada Chen');
  checks()[0].click();
  input(search, '林');
  expect(find('.lp-contacts > div:not([hidden])').textContent).toContain('林晓');
  checks()[1].click();
  input(search, 'Nobody');
  expect(find('.lp-contacts p').hidden).toBe(false);
  const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
  find(search).dispatchEvent(enter);
  expect(enter.defaultPrevented).toBe(true);
  expect(update).not.toHaveBeenCalled();
  find('form [type=submit]').click();
  expect(update).toHaveBeenCalledWith({ members: ['已有', '手动录入', 'Ada Chen', '林晓'] });
});

test('shows editable aliases for collisions and blocks duplicate or invalid local names', async () => {
  mount();
  port().postMessage({ ...directory, members: [
    ada, { ...ada, userId: 'u5', email: 'a.chen@example.test' },
    { ...lin, displayName: '陈，晓；明' }, { userId: 'u6', displayName: ' ', email: 'lee@example.test' },
  ] });
  await vi.waitFor(() => expect(checks()).toHaveLength(4));
  checks().forEach(check => check.click());
  const alias = '.lp-alias input';
  expect(find(alias).value).toBe('Ada Chen (ada)');
  for (const invalid of ['已有', 'Ada Chen (a.chen)', 'a@example.test', '张、三', '']) {
    input(alias, invalid);
    find('form [type=submit]').click();
    expect(find('form [role=alert]').textContent).toContain('不同的本机姓名');
    expect(update).not.toHaveBeenCalled();
  }
  input(alias, '设计组 Ada');
  find('form [type=submit]').click();
  expect(update).toHaveBeenCalledWith({ members: ['已有', '设计组 Ada', 'Ada Chen (a.chen)', '陈 晓 明', 'lee'] });
});

test('keeps separate choices for namesakes with no email, even if a local member uses the same name', async () => {
  mount();
  port().postMessage({ ...directory, members: ['u1', 'u2'].map(userId => ({ userId, displayName: '已有', email: '' })) });
  await vi.waitFor(() => expect(checks()).toHaveLength(2));
  checks().forEach(check => check.click());
  expect(find('#member-pending').textContent).toContain('待添加 2 人');
  find('form [type=submit]').click();
  expect(update).not.toHaveBeenCalled();
  input('.lp-alias input', '甲组');
  input('.lp-contacts > div:nth-child(2) .lp-alias input', '乙组');
  find('form [type=submit]').click();
  expect(update).toHaveBeenCalledWith({ members: ['已有', '甲组', '乙组'] });
});

test('a late directory response cannot erase an error from saving a manual addition', async () => {
  mount();
  update.mockRejectedValueOnce(new Error('保存失败'));
  input('#pm-members', '张三');
  find('form [type=submit]').click();
  await vi.waitFor(() => expect(find('form [role=alert]').textContent).toBe('保存失败'));
  port().postMessage(directory);
  await vi.waitFor(() => expect(checks()).toHaveLength(2));
  expect(find('form [role=alert]').textContent).toBe('保存失败');
  expect(find('.pm-tag').textContent).toContain('张三');
});

test('preserves draft and edited selections by account through remount, ignores a stale response and drops departed accounts', async () => {
  const draft = mount();
  port().postMessage(directory);
  await vi.waitFor(() => expect(checks()).toHaveLength(2));
  checks()[1].click();
  input('.lp-contacts > div:nth-child(2) .lp-alias input', '小林');
  input('#pm-members', '草稿');
  mount(draft);
  mount(draft);
  port(1).postMessage({ orgName: '过时', members: [] });
  port(2).postMessage({ ...directory, members: [lin, ada] });
  await vi.waitFor(() => expect(checks()[0]?.checked).toBe(true));
  expect(checks()[1].checked).toBe(false);
  expect(find('.lp-alias input').value).toBe('小林');
  expect(find('#pm-members').value).toBe('草稿');
  expect(find('.lp-directory').textContent).not.toContain('过时');
  mount(draft);
  port(3).postMessage({ ...directory, members: [ada] });
  await vi.waitFor(() => expect(checks()).toHaveLength(1));
  find('form [type=submit]').click();
  expect(update).toHaveBeenCalledWith({ members: ['已有', '草稿'] });
});

test('retries failures without exposing local history and supports manual entry with an empty directory', async () => {
  mount();
  port().postMessage({ error: true });
  await vi.waitFor(() => expect(find('.lp-directory').textContent).toContain('重试'));
  expect(document.body.textContent).not.toContain('本机历史');
  find('.lp-directory button').click();
  port(1).postMessage({ ...directory, members: [] });
  await vi.waitFor(() => expect(find('.lp-directory').textContent).toContain('没有可添加'));
  expect(find('.lp-directory').textContent).toContain('设计团队');
  input('#pm-members', '张三');
  find('form [type=submit]').click();
  expect(update).toHaveBeenCalledWith({ members: ['已有', '张三'] });
});

test('on timeout never submits stale selections, and clearing them lets manual entry proceed', async () => {
  vi.useFakeTimers();
  mount({ names: ['张三'], contacts: [], text: '', organizationNames: new Map([['u1', 'Ada Chen']]) });
  await vi.advanceTimersByTimeAsync(10000);
  expect(find('.lp-directory').textContent).toContain('加载失败');
  find('form [type=submit]').click();
  expect(update).not.toHaveBeenCalled();
  find('[data-clear]').click();
  find('form [type=submit]').click();
  expect(update).toHaveBeenCalledWith({ members: ['已有', '张三'] });
});

test('the local-only picker keeps project history and never requests a directory', () => {
  mount(undefined, false);
  expect(postMessage).not.toHaveBeenCalled();
  expect(find('.lp-contacts').textContent).toContain('本机历史');
  checks()[0].click();
  find('form [type=submit]').click();
  expect(update).toHaveBeenCalledWith({ members: ['已有', '本机历史'] });
});

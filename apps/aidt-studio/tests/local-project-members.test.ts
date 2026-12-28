// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { renderLocalProjectMembers, type MemberDraft } from '../web/localProjectMembers';

const input = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
const submit = () => input('form [type=submit]');
function project(organization = true) {
  const draft: MemberDraft = { names: [], contacts: [], text: '' };
  const update = vi.fn(async (body: { members: string[] } | { removeMember: string }) => {
    await Promise.resolve();
    if ('members' in body) render(body.members);
  });
  function render(members: string[]) {
    renderLocalProjectMembers(document.body, {
      organization, draft, members, groups: [], contacts: ['本机成员'],
      refresh: vi.fn(), assign: vi.fn(), update,
    });
  }
  render(['已有']);
  return { render, update };
}

beforeEach(() => setLang('zh', { notifyParent: false }));
afterEach(() => document.body.replaceChildren());

test('prioritizes the organization directory and confirms saved local additions after remount', async () => {
  const { update } = project();
  expect(input('form h3').textContent).toBe('添加本组织成员');
  expect(input('.lp-manual').hasAttribute('open')).toBe(false);
  expect(submit().disabled).toBe(true);
  expect(submit().textContent).toBe('添加成员（0）');
  input('.lp-manual summary').click();
  const field = input('#pm-members');
  field.value = '已有，王敏，王敏，<img src=x>';
  field.dispatchEvent(new Event('input'));
  expect(submit().disabled).toBe(false);
  field.dispatchEvent(new Event('blur'));
  expect(submit().textContent).toBe('添加成员（2）');
  submit().click();
  expect(update).toHaveBeenCalledWith({ members: ['已有', '王敏', '<img src=x>'] });
  await vi.waitFor(() => expect(input('.lp-receipt').textContent).toContain('王敏 · 已添加到本机项目'));
  expect(input('.lp-receipt').textContent).not.toContain('已有');
  expect(input('.lp-receipt').textContent).toContain('<img src=x>');
  expect(input('img')).toBeNull();
  expect(submit().disabled).toBe(true);
  expect(input('.lp-manual').hasAttribute('open')).toBe(false);
});

test('retains failed manual edits and shows no success receipt', async () => {
  const { render, update } = project();
  update.mockRejectedValueOnce(new Error('网络断开'));
  input('.lp-manual summary').click();
  input('#pm-members').value = '名单草稿';
  input('#pm-members').dispatchEvent(new Event('input'));
  submit().click();
  await vi.waitFor(() => expect(input('form [role=alert]').textContent).toBe('网络断开'));
  expect(input('.lp-receipt').textContent).toBe('');
  render(['已有']);
  expect(input('.lp-manual').hasAttribute('open')).toBe(true);
  expect(input('.pm-tag').textContent).toContain('名单草稿');
  expect(submit().textContent).toBe('添加成员（1）');
});

test('keeps manual entry and local contacts available without an organization', () => {
  project(false);
  expect(input('.lp-manual')).toBeNull();
  const contact = input('.lp-contacts input');
  contact.click();
  expect(submit().textContent).toBe('添加成员（1）');
  contact.click();
  expect(submit().disabled).toBe(true);
});

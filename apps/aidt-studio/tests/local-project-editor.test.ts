// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { openLocalProjectEditor, type EditorValues } from '../web/localProjectEditor';

const input = (id: string) => document.querySelector<HTMLInputElement>('#pm-' + id)!;
const press = (field: string, key = 'Enter') =>
  input(field).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const cover = () => document.querySelector<HTMLImageElement>('#pm-cover-img')!.getAttribute('src');
const message = () => document.querySelector('#pm-error')?.textContent;
const image = 'data:image/png;base64,AAAA';

function open(opts: Partial<Parameters<typeof openLocalProjectEditor>[0]> = {}) {
  const onSave = vi.fn(async (_: EditorValues) => {});
  const apiWithJobPoll = vi.fn().mockResolvedValue({ ok: true, dataUrl: image });
  openLocalProjectEditor({
    kind: 'project', suggestions: ['实地调研'], defaultCover: name => '/default/' + name,
    onSave, apiWithJobPoll, ...opts,
  });
  return { onSave, apiWithJobPoll };
}

beforeEach(() => setLang('zh'));
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

test('creates a project without a group and manages names and tags independently', () => {
  const { onSave } = open();
  expect(document.querySelector('#pm-team')).toBeNull();
  expect(document.activeElement).toBe(input('title'));
  input('title').value = ' 校园 ';
  input('members').value = 'Ada Lovelace、张三，李四;Ada Lovelace';
  press('members');
  const names = document.querySelectorAll<HTMLButtonElement>('#pm-members, .pm-tag button');
  expect(names).toHaveLength(4);
  names[1].click();
  input('members').value = 'O\'Brien';
  input('tag-input').value = '#实地调研';
  press('tag-input');
  document.querySelector<HTMLButtonElement>('[data-sug]')!.click();
  input('tag-input').value = '教育';
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({
    name: '校园', members: ['Ada Lovelace', '李四', "O'Brien"], tags: ['实地调研', '教育'],
  });
});

test('pasting a spreadsheet roster keeps full names and tag overflow blocks saving until corrected', () => {
  const { onSave } = open();
  input('title').value = '调研';
  const paste = Object.assign(new Event('paste', { cancelable: true }), {
    clipboardData: { getData: () => '李四\tAda Lovelace\r\n李四\tJean Grey' },
  });
  input('members').dispatchEvent(paste);
  expect(paste.defaultPrevented).toBe(true);
  const tag = input('tag-input');
  for (const invalid of ['1,2,3,4,5,6,7,8,9', '长'.repeat(17)]) {
    tag.value = invalid;
    press('tag-input');
    input('submit').click();
    expect(tag.validity.customError).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
  }
  tag.value = '校园';
  tag.dispatchEvent(new Event('input'));
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '调研', members: ['李四', 'Ada Lovelace', 'Jean Grey'], tags: ['校园'] });
});

test('only offers the project roster, preserves full names, and scopes group cover generation', async () => {
  const { onSave, apiWithJobPoll } = open({
    kind: 'group', projectName: '校园', roster: ['王五', 'Ada Lovelace', '<img src=x>'],
    existing: { name: '访谈组', members: ['Ada Lovelace'], tags: ['调研'] },
  });
  const boxes = document.querySelectorAll<HTMLInputElement>('input[name="member"]');
  expect(boxes).toHaveLength(3);
  expect(document.querySelector('.pm-roster img, #pm-members')).toBeNull();
  expect(boxes[1].checked).toBe(true);
  boxes[1].click();
  boxes[0].click();
  input('gen').click();
  expect(input('submit').disabled).toBe(true);
  expect(apiWithJobPoll).toHaveBeenCalledWith('/api/image/test', expect.objectContaining({
    projectName: '校园 · 访谈组', projectTags: ['调研'],
  }), expect.any(Function));
  await vi.waitFor(() => expect(cover()).toBe(image));
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '访谈组', members: ['王五'], tags: ['调研'], coverImage: image });
});

test('an empty roster gives actionable guidance and supports creating a group before assignment', () => {
  setLang('en');
  const { onSave } = open({ kind: 'group', roster: [] });
  expect(document.querySelector('.pm-roster')?.textContent).toContain('Edit project');
  input('title').value = 'First group';
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: 'First group', members: [], tags: [] });
});

test('an unavailable model, a black image or a status-only response keeps the previous cover', async () => {
  const { onSave, apiWithJobPoll } = open({
    existing: { name: '玉米', members: ['李四'], tags: [], coverUrl: '/api/workshops/abc/cover?v=1' },
  });
  const original = cover();
  apiWithJobPoll.mockRejectedValueOnce(new Error('图片模型未安装'))
    .mockResolvedValueOnce({ ok: true, isBlack: true, dataUrl: image })
    .mockResolvedValueOnce({ ok: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    input('gen').click();
    await vi.waitFor(() => expect(input('submit').disabled).toBe(false));
    expect(message()).toBeTruthy();
    expect(cover()).toBe(original);
  }
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '玉米', members: ['李四'], tags: [] });
});

test('reset is explicit, save failures keep inputs, and retry is possible', async () => {
  const { onSave } = open({
    existing: { name: '农场', members: ['李四'], tags: [], coverUrl: '/api/workshops/abc/cover?v=1' },
  });
  onSave.mockRejectedValueOnce(new Error('请先从小组移除成员'));
  input('reset').click();
  expect(cover()).toContain('default/');
  input('submit').click();
  input('submit').click();
  await vi.waitFor(() => expect(message()).toContain('请先从小组移除成员'));
  expect(onSave).toHaveBeenCalledTimes(1);
  input('submit').click();
  expect(onSave).toHaveBeenLastCalledWith({ name: '农场', members: ['李四'], tags: [], coverImage: '' });
  await vi.waitFor(() => expect(document.querySelector('#project-modal')).toBeNull());
});

test('closing during cover generation cancels polling and ignores the stale result', async () => {
  const { apiWithJobPoll } = open();
  let finish!: (result: { ok: boolean; dataUrl: string }) => void;
  apiWithJobPoll.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  input('title').value = '项目一';
  input('gen').click();
  const shouldAbort = apiWithJobPoll.mock.calls[0][2];
  expect(shouldAbort()).toBe(false);
  press('title', 'Escape');
  expect(shouldAbort()).toBe(true);
  open();
  finish({ ok: true, dataUrl: image });
  await Promise.resolve();
  expect(cover()).not.toBe(image);
});

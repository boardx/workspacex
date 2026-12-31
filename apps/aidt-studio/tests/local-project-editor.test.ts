// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AIDT_COVER_MAX_CHARS, AidtCover } from '@repo/contracts/aidt-cover';
import { setLang } from '../web/i18n';
import { openLocalProjectEditor, type EditorValues } from '../web/localProjectEditor';
import { createTitleCover } from '../web/localTitleCover';

const input = (id: string) => document.querySelector<HTMLInputElement>('#pm-' + id)!;
const description = () => document.querySelector<HTMLTextAreaElement>('textarea[name=description]')!;
const press = (field: string, key = 'Enter') =>
  input(field).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const cover = () => document.querySelector<HTMLImageElement>('#pm-cover-img')!.getAttribute('src');
const message = () => document.querySelector('#pm-error')?.textContent;
const image = 'data:image/png;base64,AAAA';
const jpeg = 'data:image/jpeg;base64,' + btoa('\xff\xd8\xff\x00\xff\xd9');

function mockCanvas() {
  vi.stubGlobal('Path2D', class {});
  const fillText = vi.fn();
  const noop = () => {};
  const context = {
    fillText, measureText: (text: string) => ({ width: Array.from(text).length * 48 }),
    fillRect: noop, save: noop, restore: noop, beginPath: noop, arc: noop, lineTo: noop, clip: noop,
    fill: noop, stroke: noop, translate: noop, createLinearGradient: () => ({ addColorStop: noop }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(jpeg);
  return { fillText, encode };
}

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
  vi.unstubAllGlobals();
});

test('project creation offers the web name, optional course and cover, adding people only after creation', () => {
  const { onSave } = open({ courseTags: ['实地调研', '"><img src=x>'] });
  expect(document.querySelector('#pm-team, #pm-members, #pm-search, #pm-tag-input, [name=description], datalist img')).toBeNull();
  expect(document.querySelectorAll('datalist option')).toHaveLength(2);
  expect(document.activeElement).toBe(input('title'));
  expect(input('title').maxLength).toBe(60);
  expect(input('course').maxLength).toBe(37);
  expect(input('submit').disabled).toBe(true);
  expect(input('gen').disabled).toBe(true);
  input('title').value = ' 校园 ';
  input('title').dispatchEvent(new Event('input'));
  expect(input('gen').disabled).toBe(false);
  input('course').value = ' 实地调研 ';
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '校园', members: [], tags: [], courseTag: '实地调研' });
});

test('keeps legacy tags separate from the course tag, blocking overflow until corrected', () => {
  const { onSave } = open({ roster: ['李四'], existing: { name: '校园', members: ['李四'], tags: ['农业'], courseTag: '课程' } });
  expect(input('search')).toBeNull();
  const tag = input('tag-input');
  for (const invalid of ['1,2,3,4,5,6,7,8,9,10', '长'.repeat(33)]) {
    tag.value = invalid;
    press('tag-input');
    input('submit').click();
    expect(tag.validity.customError).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
  }
  tag.value = '校园';
  tag.dispatchEvent(new Event('input'));
  document.querySelector<HTMLButtonElement>('[data-sug]')!.click();
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '校园', members: ['李四'], tags: ['农业', '校园', '实地调研'] });
});

test('project editing promotes a legacy course to chips and flushes the uncommitted draft on Save', () => {
  const { onSave } = open({ existing: { name: '校园', members: [], tags: ['历史'], courseTag: '服务设计' } });
  const course = input('course');
  expect(course.parentElement!.textContent).toContain('服务设计');
  course.value = ' Design  Lab ';
  press('course');
  course.value = 'design lab';
  press('course', ',');
  course.value = '体验';
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '校园', members: [], tags: ['历史'], courseTags: ['服务设计', 'Design Lab', '体验'] });
});

test('project course chip removal is explicit and independent of free-form tags', () => {
  const { onSave } = open({ existing: { name: '校园', members: [], tags: [], courseTags: ['旧课', '<img src=x>'] } });
  expect(document.querySelector('.pm-tag img')).toBeNull();
  expect(input('tag-input')).toBeNull();
  press('course', 'Backspace');
  document.querySelector<HTMLButtonElement>('[aria-label="移除标签 旧课"]')!.click();
  press('title', 'Escape');
  expect(input('discard').hidden).toBe(false);
  input('resume').click();
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '校园', members: [], tags: [], courseTags: [] });
});

test('course limits reserve space for retained tags and accept 37 UTF-16 units', () => {
  const { onSave } = open({ existing: { name: '校园', members: [], tags: ['历史'], courseTags: [] } });
  const course = input('course');
  for (const bad of ['📚'.repeat(19), Array.from({ length: 19 }, (_, i) => '课' + i).join(',')]) {
    course.value = bad;
    course.dispatchEvent(new Event('input'));
    input('submit').click();
    expect(onSave).not.toHaveBeenCalled();
    expect(course.validity.customError || message()).toBeTruthy();
  }
  const good = '📚'.repeat(18) + 'A';
  course.value = good;
  course.dispatchEvent(new Event('input'));
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ courseTags: [good] }));
});

test('new groups show the optional description below tags without extra fields', () => {
  const { onSave } = open({ kind: 'group' });
  expect(document.querySelector('#project-modal :is(details, summary, [name=task], [name=scenario])')).toBeNull();
  const field = description();
  expect(field.labels![0].textContent).toContain('小组描述');
  expect(field.labels![0].previousElementSibling?.contains(input('tag-input'))).toBe(true);
  expect(field.required).toBe(false);
  expect(field.maxLength).toBe(500);
  input('title').value = '走访组';
  input('title').dispatchEvent(new Event('input'));
  field.value = '  现场访谈  ';
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '走访组', members: [], tags: [], localGroupDetails: { description: '现场访谈' } });
});

test('clearing the last group detail explicitly saves an empty object', () => {
  const { onSave } = open({
    kind: 'group', existing: { name: '走访组', members: [], tags: [], localGroupDetails: { description: '访谈' } },
  });
  description().value = ' ';
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '走访组', members: [], tags: [], localGroupDetails: {} });
});

test('a single member can be searched and stays selected when clearing the search, without a bulk action', () => {
  const { onSave } = open({ kind: 'group', roster: ['林晓'], existing: { name: '访谈', members: [], tags: [] } });
  const search = input('search');
  expect(search).not.toBeNull();
  expect(search.getAttribute('aria-label')).toMatch(/搜索.*成员/);
  expect(input('select-visible')).toBeNull();
  const member = document.querySelector<HTMLInputElement>('[name=member]')!;
  member.click();
  search.value = '王五';
  search.dispatchEvent(new Event('input'));
  expect(member.closest('[hidden]')).not.toBeNull();
  expect(document.querySelector('.pm-roster [role=status]:not([hidden])')).not.toBeNull();
  expect(input('count').textContent).toBe('1 / 1');
  expect(press('search')).toBe(false);
  expect(onSave).not.toHaveBeenCalled();
  press('search', 'Escape');
  expect(search.value).toBe('');
  expect(member.closest('[hidden]')).toBeNull();
  expect(member.checked).toBe(true);
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '访谈', members: ['林晓'], tags: [] });
});

test('assigned people cannot be added elsewhere but old assignments remain editable', () => {
  const { onSave } = open({
    kind: 'group', roster: ['王五', '林晓'], existing: { name: '调研', members: ['王五'], tags: [] },
    assignedElsewhere: new Map([['王五', '旧组'], ['林晓', '<img src=x>']]),
  });
  const boxes = document.querySelectorAll<HTMLInputElement>('input[name="member"]');
  expect(input('title').maxLength).toBe(120);
  expect(boxes[0].checked).toBe(true);
  expect(boxes[0].disabled).toBe(false);
  expect(boxes[1].disabled).toBe(true);
  boxes[1].click();
  expect(boxes[1].checked).toBe(false);
  expect(document.querySelector('.pm-roster img')).toBeNull();
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '调研', members: ['王五'], tags: [] });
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
  expect(document.querySelector('.pm-roster')?.textContent).toContain('Project members');
  input('title').value = 'First group';
  input('title').dispatchEvent(new Event('input'));
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: 'First group', members: [], tags: [] });
});

test('an unavailable model, a black image or a status-only response keeps the previous cover', async () => {
  const { onSave, apiWithJobPoll } = open({
    existing: { name: '玉米', members: ['李四'], tags: [], coverUrl: '/api/workshops/abc/cover?v=1' },
  });
  const original = cover();
  expect(input('title-cover').hidden).toBe(true);
  apiWithJobPoll.mockRejectedValueOnce(new Error('图片模型未安装'))
    .mockResolvedValueOnce({ ok: true, isBlack: true, dataUrl: image })
    .mockResolvedValueOnce({ ok: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    input('gen').click();
    await vi.waitFor(() => expect(input('submit').disabled).toBe(false));
    expect(message()).toBeTruthy();
    expect(cover()).toBe(original);
    expect(input('title-cover').hidden).toBe(false);
  }
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({ name: '玉米', members: ['李四'], tags: [] });
});

test.each(['project', 'group'] as const)('a %s title cover requires explicit local action after AI failure', async (kind) => {
  const { encode, fillText } = mockCanvas();
  const { onSave, apiWithJobPoll } = open({
    kind, existing: { name: '第一组', members: [], tags: [], coverUrl: '/cover/original' },
  });
  const original = cover();
  apiWithJobPoll.mockRejectedValueOnce(new Error('图片服务暂不可用'));
  input('gen').click();
  await vi.waitFor(() => expect(input('title-cover').hidden).toBe(false));
  expect(input('title-cover-hint').hidden).toBe(false);
  expect(encode).not.toHaveBeenCalled();
  expect(cover()).toBe(original);
  input('title').value = '校园服务设计';
  input('title').dispatchEvent(new Event('input'));
  input('title-cover').click();
  await vi.waitFor(() => expect(cover()).toBe(jpeg));
  expect(fillText.mock.calls.some(([text]) => text === '校园服务设计')).toBe(true);
  expect(input('title-cover').hidden).toBe(true);
  expect(message()).toBe('');
  expect(apiWithJobPoll).toHaveBeenCalledTimes(1);
  expect(onSave).not.toHaveBeenCalled();
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: '校园服务设计', coverImage: jpeg }));
});

test('a failed local export preserves the existing cover and does not prevent an AI retry or restore', async () => {
  const { encode } = mockCanvas();
  encode.mockReturnValue('data:,');
  const { apiWithJobPoll } = open({ existing: { name: '设计', members: [], tags: [], coverUrl: '/cover/original' } });
  const original = cover();
  apiWithJobPoll.mockResolvedValueOnce({ ok: false });
  input('gen').click();
  await vi.waitFor(() => expect(input('title-cover').hidden).toBe(false));
  input('title-cover').click();
  await vi.waitFor(() => expect(message()).toContain('文字封面制作失败'));
  expect(cover()).toBe(original);
  expect(apiWithJobPoll).toHaveBeenCalledTimes(1);
  input('gen').click();
  await vi.waitFor(() => expect(cover()).toBe(image));
  expect(input('title-cover').hidden).toBe(true);
  input('restore').click();
  expect(cover()).toBe(original);
});

test('title covers reject blank names, truncate long text, and retry oversized JPEGs at lower quality', () => {
  const { encode, fillText } = mockCanvas();
  expect(() => createTitleCover('  ', 'group')).toThrow();
  expect(encode).not.toHaveBeenCalled();
  encode.mockReturnValueOnce(jpeg + 'A'.repeat(AIDT_COVER_MAX_CHARS));
  const url = createTitleCover('校园 Design Workshop '.repeat(6), 'project');
  expect(AidtCover.safeParse(url).success).toBe(true);
  expect(encode).toHaveBeenCalledTimes(2);
  expect(encode.mock.calls[1][1]).toBeLessThan(encode.mock.calls[0][1]!);
  const canvas = encode.mock.contexts[0] as HTMLCanvasElement;
  expect(canvas.width / canvas.height).toBe(16 / 9);
  expect(fillText.mock.calls.at(-1)?.[0]).toMatch(/…$/);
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
  input('title').dispatchEvent(new Event('input'));
  input('gen').click();
  const shouldAbort = apiWithJobPoll.mock.calls[0][2];
  expect(shouldAbort()).toBe(false);
  press('title', 'Escape');
  expect(shouldAbort()).toBe(false);
  input('discard-yes').click();
  expect(shouldAbort()).toBe(true);
  open();
  finish({ ok: true, dataUrl: image });
  await Promise.resolve();
  expect(cover()).not.toBe(image);
});

test('group drafts survive cancellation and blank names cannot be submitted', () => {
  open({ kind: 'group' });
  input('title').value = '   ';
  input('title').dispatchEvent(new Event('input'));
  expect(input('submit').disabled).toBe(true);
  input('title').value = '新'.repeat(120);
  input('title').dispatchEvent(new Event('input'));
  expect(input('name-count').textContent).toBe('120 / 120');
  press('title', 'Escape');
  expect(document.activeElement).toBe(input('resume'));
  input('resume').click();
  expect(input('title').value).toHaveLength(120);
  expect(input('submit').disabled).toBe(false);
});

test('bulk selection only changes unassigned matches, escape clears the query first', () => {
  open({ kind: 'group', roster: ['Anna','Annie','Bob'], assignedElsewhere: new Map([['Annie','Other']]) });
  input('select-visible').click();
  expect(input('count').textContent).toBe('2 / 3');
  input('search').value = 'AN';
  input('search').dispatchEvent(new Event('input'));
  input('select-visible').click();
  expect(document.querySelector<HTMLInputElement>('[name=member]:checked')?.value).toBe('2');
  expect(input('count').textContent).toBe('1 / 3');
  press('search', 'Escape');
  expect(input('search').value).toBe('');
  expect(input('discard').hidden).toBe(true);
});

test('suggestions follow chip edits and the original cover can be recovered before saving', async () => {
  const { onSave } = open({ kind: 'group', existing: { name: 'A', members: [], tags: ['实地调研'], coverUrl: '/original' } });
  const suggestion = document.querySelector<HTMLButtonElement>('[data-sug]')!;
  expect(suggestion.disabled).toBe(true);
  press('tag-input', 'Backspace');
  expect(suggestion.disabled).toBe(false);
  input('reset').click();
  expect(input('reset').disabled).toBe(true);
  input('restore').click();
  expect(cover()).toContain('/original');
  onSave.mockRejectedValueOnce(new Error('offline'));
  input('submit').click();
  expect(input('submit').textContent).toContain('正在保存');
  expect(document.querySelector<HTMLButtonElement>('[data-pm-close]')!.disabled).toBe(true);
  await vi.waitFor(() => expect(message()).toBe('offline'));
  expect(document.querySelector<HTMLButtonElement>('[data-pm-close]')!.disabled).toBe(false);
  expect(onSave).toHaveBeenCalledWith({ name: 'A', members: [], tags: [] });
});

test('filters longer rosters and preserves legacy details when clearing the description', () => {
  const roster = Array.from({ length: 12 }, (_, i) => '学员' + i);
  const legacy = { task: ' 采访 ', scenario: '图书馆' };
  const { onSave } = open({
    kind: 'group', roster,
    existing: { name: '调研', members: ['学员1'], tags: [], localGroupDetails: { description: '</textarea><img>', ...legacy } },
  });
  expect(document.querySelector('.pm-fields :is(img, details, [name=task], [name=scenario])')).toBeNull();
  expect(description().value).toBe('</textarea><img>');
  const search = input('search');
  search.value = '学员9';
  search.dispatchEvent(new Event('input'));
  const visible = document.querySelectorAll<HTMLInputElement>('.pm-roster label:not([hidden]) input');
  expect(visible).toHaveLength(1);
  visible[0].click();
  expect(document.querySelector('#pm-count')!.textContent).toBe('2 / 12');
  description().value = '';
  input('submit').click();
  expect(onSave).toHaveBeenCalledWith({
    name: '调研', members: ['学员1', '学员9'], tags: [], localGroupDetails: legacy,
  });
});

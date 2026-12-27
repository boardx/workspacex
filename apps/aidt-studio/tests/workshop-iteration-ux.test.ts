// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { createStoryboardStudio } from '../web/storyboardStudio';
import { appendTestForm } from '../web/testStudio';
import { testView } from '../web/testWorkflow';
import type { StoryboardFrame, Workshop } from '../web/types';

const el = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
const settle = () => vi.advanceTimersByTimeAsync(0);
const edit = (selector: string, value: string) => {
  const input = el(selector);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
beforeEach(() => {
  setLang('zh');
  vi.useFakeTimers();
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

function board(length = 6) {
  const frames = Array.from({ length }, (_, index) => ({
    index, title: '场景' + index, desc: '故事', imagePrompt: '提示', iterationNote: '修改',
    dataUrl: index % 2 ? '' : 'original', model: 'ink', elapsedMs: 200,
  }));
  let current = {
    id: 'g', artifacts: { saved: [], drafts: [] },
    steps: [null, null, null, null, {
      activeStoryboardId: 'b', storyboardFrames: frames,
      storyboardGallery: [{ id: 'a', version: 1, frames }, { id: 'b', version: 2, frames }],
    }],
  } as unknown as Workshop;
  let busy = false;
  const request = vi.fn(async (_id: string, _path: string, body: Record<string, unknown>) => {
    const next = structuredClone(current);
    if (body.frames) next.steps[4].storyboardFrames = body.frames as StoryboardFrame[];
    return next;
  });
  const studio = createStoryboardStudio({
    current: () => current, replace: next => { current = next; }, busy: () => busy,
    refresh: value => { busy = value; document.body.replaceChildren(studio.render()); },
    uploadOnly: () => true, workspaceImages: false, localBlocked: () => true,
    engineName: () => '', localParams: () => ({}), request,
    drain: async () => true, refreshEngine: vi.fn(), sync: vi.fn(), cancel: vi.fn(), lightbox: vi.fn(),
    escape: text => text, resize: async () => 'replacement',
    iteration: () => document.createElement('div'), promptVoice: () => document.createElement('button'),
  });
  document.body.replaceChildren(studio.render());
  return { request, frames: () => current.steps[4].storyboardFrames! };
}

test('copy keeps the latest text, leaves the image behind and respects the 12-frame limit', async () => {
  const { frames } = board(11);
  edit('#sb-ed-desc', '临时改动');
  el('.sb2-copy').click();
  await settle();
  expect(frames()).toHaveLength(12);
  expect(frames()[1]).toEqual({ index: 1, title: '场景0', desc: '临时改动', imagePrompt: '提示', iterationNote: '修改' });
  expect(frames()[0].dataUrl).toBe('original');
  expect(el('.sb2-copy')).toBeNull();
  expect(el('.sb2-thumb.is-focus em').textContent).toBe('02');
});

test('copy, move and delete renumber only matching generated prefixes, never numeric story content', async () => {
  const { frames } = board();
  const titles = () => frames().map(frame => frame.title);
  const custom = ['3.5 分钟后', '10-12 岁学生体验', '2.0 版界面', '10 · 自定编号'];
  ['01 · 购票', ...custom, '06 · 验证目标'].forEach((title, i) => { frames()[i].title = title; });
  el('.sb2-copy').click();
  await settle();
  expect(titles()).toEqual(['01 · 购票', '02 · 购票', ...custom, '07 · 验证目标']);
  el('.sb2-move[data-move="1"]').click();
  await settle();
  expect(titles()).toEqual(['01 · 购票', custom[0], '03 · 购票', ...custom.slice(1), '07 · 验证目标']);
  el('.sb2-del').click();
  el('[data-ok]').click();
  await settle();
  expect(titles()).toEqual(['01 · 购票', ...custom, '06 · 验证目标']);
  expect(frames().map(frame => frame.index)).toEqual([0, 1, 2, 3, 4, 5]);
});

test('cancel replacement preserves the sketch, confirmation replaces only its image', async () => {
  const { request, frames } = board();
  const file = el('.sb2 input[type=file]');
  const upload = () => file.dispatchEvent(new Event('change'));
  Object.defineProperty(file, 'files', { value: [new File(['data'], 'image.png')] });
  upload();
  el('[data-cancel]').click();
  await settle();
  expect(request).not.toHaveBeenCalled();
  upload();
  el('[data-ok]').click();
  await settle();
  expect(frames()[0]).toMatchObject({ dataUrl: 'replacement', desc: '故事', imagePrompt: '提示' });
});

test('delete names the chosen version and only proceeds after explicit confirmation', async () => {
  const { request } = board();
  el('.sb2-delete-version').click();
  expect(el('.modal-dialog').textContent).toContain('V2');
  el('[data-cancel]').click();
  await settle();
  expect(request).not.toHaveBeenCalled();
  el('.sb2-delete-version').click();
  el('[data-ok]').click();
  await settle();
  expect(request.mock.calls[0][2]).toMatchObject({ action: 'delete_storyboard_version', versionId: 'b' });
});

test('navigation keeps keyboard focus, announces missing images and ignores keystrokes in the editor', async () => {
  board();
  const press = async (target: string, key: string) => {
    el(target).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await settle();
  };
  await press('.sb2-thumb', 'ArrowRight');
  expect(document.activeElement).toBe(el('.sb2-thumb.is-focus'));
  expect(document.activeElement?.getAttribute('aria-label')).toContain('缺少画面');
  await press('#sb-ed-title', 'Home');
  expect(el('#sb-ed-title').value).toBe('场景1');
  await press('.sb2-thumb.is-focus', 'End');
  expect(el('#sb-ed-title').value).toBe('场景5');
  await press('.sb2-thumb.is-focus', 'Home');
  expect(el('#sb-ed-title').value).toBe('场景0');
});

test('retry after a failed autosave retains edits across navigation', async () => {
  const { request, frames } = board();
  request.mockRejectedValueOnce(new Error('offline'));
  edit('#sb-ed-title', '暂存标题');
  await vi.advanceTimersByTimeAsync(450);
  el('.sb2-next').click();
  await settle();
  expect(el('.sb2-retry').hidden).toBe(false);
  expect(el('.sb2-save-status').textContent).toContain('未保存');
  el('.sb2-retry').click();
  await settle();
  expect(frames()[0].title).toBe('暂存标题');
  expect(el('.sb2-retry').hidden).toBe(true);
  expect(el('.sb2-save-status').textContent).toContain('已保存');
});

test('find the next missing image and wrap around without an image request', async () => {
  const { request } = board();
  for (const index of [1, 3, 5, 1]) {
    el('.sb2-find-missing').click();
    await settle();
    expect(el('#sb-ed-title').value).toBe('场景' + index);
  }
  expect(request).not.toHaveBeenCalled();
});

function feedback(positive = '', negative = '') {
  const st = {
    confirmed: false, fields: { 测试目标: '可以独立预约吗？' },
    feedbackGrid: { positive, negative, question: '', newIdea: '' },
  };
  const ws = { id: 'g', steps: [null, null, null, null, null, st], artifacts: { saved: [] } } as unknown as Workshop;
  const save = vi.fn(), loop = vi.fn();
  appendTestForm(document.body, {
    st: ws.steps[5], view: testView(ws, {}), busy: false, current: () => true,
    save, back: vi.fn(), loop, voice: () => document.createElement('button'),
  });
  return { save, loop };
}

test('empty observations focus the first field and only nonblank quadrants count', () => {
  const { save } = feedback();
  edit('#test-positive', '  ');
  el('#save-test-feedback').click();
  expect(document.activeElement).toBe(el('#test-positive'));
  expect(el('.test-grid-status.is-error').textContent).toContain('0/4');
  expect(save).not.toHaveBeenCalled();
  edit('#test-negative', '入口难找');
  expect(el('.test-grid-status').textContent).toContain('1/4');
  el('#save-test-feedback').click();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ negative: '入口难找', positive: '' }), [8, 9]);
});

test('review saved feedback as plain text, omitting empty quadrants', () => {
  feedback('<b>反馈</b>');
  expect(el('.test-feedback-summary div').textContent).toContain('<b>反馈</b>');
  expect(el('.test-feedback-summary b')).toBeNull();
  expect(document.querySelectorAll('.test-feedback-summary div')).toHaveLength(1);
});

test('show the saved testing goal alongside the feedback grid', () => {
  feedback();
  expect(el('.test-goal-summary').textContent).toContain('可以独立预约吗？');
});

test('guide an empty iteration back to the field and allow explicit improvements or recorded friction', () => {
  const { loop } = feedback('易懂');
  el('.dschool-loop-bar .ghost').click();
  expect(loop).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(el('#test-improvements'));
  edit('#test-improvements', '提前提示');
  el('.dschool-loop-bar .ghost').click();
  expect(loop).toHaveBeenCalledWith('提前提示');
  document.body.replaceChildren();
  const next = feedback('', '入口难找');
  el('.dschool-loop-bar .ghost').click();
  expect(next.loop).toHaveBeenCalledWith('入口难找');
});

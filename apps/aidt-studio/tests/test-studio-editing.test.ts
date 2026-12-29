// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanGroupArtifact } from '../../web/lib/aidt/group-artifact';
import { materializeCard } from '../web/templates';
import { setLang } from '../web/i18n';
import { appendTestForm } from '../web/testStudio';
import { testView, iterationMatches, verifyTestSave, type TestCard } from '../web/testWorkflow';
import type { Workshop } from '../web/types';

const field = (key: string) => document.querySelector<HTMLTextAreaElement>('#test-' + key)!;
const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
const fill = (key: string, value: string) => {
  field(key).value = value;
  field(key).dispatchEvent(new Event('input', { bubbles: true }));
};

function mount(card: TestCard, confirmed = false) {
  const st = {
    confirmed, fields: { 测试目标: '能否独立预约？', 本轮改进: '加强对比度' },
    feedbackGrid: { positive: '入口清楚', negative: '  字体小  ', question: '', newIdea: '放大数字\n增强对比\n放大数字' },
  };
  const ws = {
    id: 'workshop', artifacts: { saved: [] },
    steps: [null, null, null, {
      fields: {}, selectedTop3Id: 'chosen', top3Cards: [{ id: 'other', title: '其他方案' }, { id: 'chosen', title: '预约显示屏' }],
    }, { fields: { 原型用途: '显示余量' } }, st],
  } as unknown as Workshop;
  const view = testView(ws, { 's6-workshop-card': String(card) });
  const save = vi.fn();
  document.body.innerHTML = '<div class="dschool-test-studio"></div><button id="btn-confirm-step"></button>';
  appendTestForm(document.querySelector('div')!, {
    st: ws.steps[5], view, save, current: () => true, loop: vi.fn(), back: vi.fn(), busy: false,
    voice: () => document.createElement('button'),
  });
  return { view, save, ws };
}

beforeEach(() => setLang('zh'));
afterEach(() => document.body.replaceChildren());

test('the goal references the selected prototype and its purpose without changing a saved goal', () => {
  mount(7);
  expect(button('.test-prototype-context').textContent).toContain('显示余量');
  expect(field('goal').placeholder).toContain('预约显示屏');
  expect(field('goal').value).toBe('能否独立预约？');
});

test('save status follows edits, including reverting a legacy field with extra spaces', () => {
  mount(8);
  expect(button('.test-draft-status').textContent).toBe('已保存');
  fill('negative', '不易识别');
  expect(button('.test-draft-status').textContent).toContain('未保存');
  expect(button('#btn-confirm-step').disabled).toBe(true);
  fill('negative', '字体小');
  expect(button('.test-draft-status').textContent).toBe('已保存');
  expect(button('#test-revert').hidden).toBe(true);
});

test('a chat reply that advances the checklist cannot hide or discard a draft on the previous card', async () => {
  const step = { confirmed: false, ready: false, fields: {}, feedbackGrid: null };
  const ws = { id: 'chat', artifacts: { saved: [] }, steps: [null, null, null, null, null, step] } as unknown as Workshop;
  const drafts = {};
  const save = vi.fn();
  const draw = () => {
    document.body.innerHTML = '<div class="dschool-test-studio"></div>';
    const view = testView(ws, drafts);
    appendTestForm(document.querySelector('div')!, {
      st: ws.steps[5], view, save, current: () => true, loop: vi.fn(), back: vi.fn(), busy: false,
      voice: () => document.createElement('button'),
    });
    return view;
  };
  draw();
  fill('goal', '未提交的测试目标');
  Object.assign(step, { ready: true, fields: { 测试目标: '聊天中的测试目标' } });
  const checklist = draw();
  expect(checklist.card).toBe(7);
  expect(field('goal').value).toBe('未提交的测试目标');
  button('#test-revert').click();
  button('[data-ok]').click();
  await Promise.resolve();
  expect(field('goal').value).toBe('聊天中的测试目标');
  expect(checklist.dirty()).toBe(false);
  expect(save).not.toHaveBeenCalled();

  expect(draw().card).toBe(8);
  fill('negative', '本地观察');
  Object.assign(step, { feedbackGrid: { positive: '聊天反馈', negative: '', question: '', newIdea: '' } });
  const grid = draw();
  expect(grid.card).toBe(8);
  expect(field('negative').value).toBe('本地观察');
  button('#save-test-feedback').click();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ positive: '聊天反馈', negative: '本地观察' }), [8, 9]);
  grid.saved();
  expect(draw().card).toBe(9);
});

test('revert requires confirmation, restores all quadrants and writes nothing to the server', async () => {
  const { view, save } = mount(8);
  fill('positive', '临时想法');
  fill('negative', '临时痛点');
  button('#test-revert').click();
  button('[data-cancel]').click();
  await Promise.resolve();
  expect(field('positive').value).toBe('临时想法');
  button('#test-revert').click();
  button('[data-ok]').click();
  await Promise.resolve();
  expect(field('positive').value).toBe('入口清楚');
  expect(field('negative').value).toBe('  字体小  ');
  expect(view.dirty()).toBe(false);
  expect(save).not.toHaveBeenCalled();
});

test('keyboard save respects IME, plain newlines, disabled actions and repeated keys', () => {
  const { save } = mount(7);
  const press = (options: KeyboardEventInit) => field('goal').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ...options }));
  press({});
  press({ ctrlKey: true, isComposing: true });
  press({ ctrlKey: true, repeat: true });
  expect(save).not.toHaveBeenCalled();
  press({ ctrlKey: true });
  press({ metaKey: true });
  expect(save).toHaveBeenCalledTimes(2);
  button('#save-test-goal').disabled = true;
  press({ ctrlKey: true });
  expect(save).toHaveBeenCalledTimes(2);
});

test('each recording control identifies its target and retains its changing action label', () => {
  mount(8);
  for (const key of ['positive', 'negative', 'question', 'newIdea']) {
    const mic = button('#test-record-' + key);
    expect(mic.getAttribute('aria-controls')).toBe(field(key).id);
    expect(mic.getAttribute('aria-labelledby')).toBe(mic.id + ' test-heading-' + key);
    expect(button('#test-heading-' + key).textContent).toBe(field(key).getAttribute('aria-label'));
  }
});

function move(from: string, to: string) {
  const select = document.querySelector<HTMLSelectElement>('#test-move-' + from)!;
  select.value = to;
  select.dispatchEvent(new Event('change'));
}

test('reclassify a selected line and preserve both neighboring observations and destination', () => {
  const { save } = mount(8);
  fill('positive', '清楚\n看不清\n方便');
  fill('negative', '弱光');
  field('positive').setSelectionRange(3, 6);
  move('positive', 'negative');
  expect(field('positive').value).toBe('清楚\n方便');
  expect(field('negative').value).toBe('弱光\n看不清');
  button('#save-test-feedback').click();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ positive: '清楚\n方便', negative: '弱光\n看不清' }), [8, 9]);
});

test('move a whole quadrant when nothing is selected, except while an upload locks the form', () => {
  mount(8);
  button('#save-test-feedback').disabled = true;
  move('positive', 'question');
  expect(field('question').value).toBe('');
  button('#save-test-feedback').disabled = false;
  move('positive', 'question');
  expect(field('question').value).toBe('入口清楚');
  expect(field('positive').value).toBe('');
  expect(button('#test-move-positive').disabled).toBe(true);
});

test('using feedback appends unique lines and preserves the priority already typed', () => {
  const { view } = mount(9);
  fill('improvements', '原计划\n增强对比');
  button('#test-use-newIdea').click();
  button('#test-use-newIdea').click();
  expect(view.value('improvements')).toBe('原计划\n增强对比\n放大数字');
  expect(document.activeElement).toBe(field('improvements'));
});

test.each([8, 9] as const)('confirmed card %d can be focused for copying but cannot submit', card => {
  const { save } = mount(card, true);
  const input = field(card === 8 ? 'positive' : 'improvements');
  input.focus();
  expect(input.readOnly).toBe(true);
  expect(document.activeElement).toBe(input);
  expect(document.querySelector('.test-move, .test-use, #test-revert')).toBeNull();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true }));
  expect(save).not.toHaveBeenCalled();
});

test('task completion uses elapsed time, rejects a running clock, and verifies a sanitized saved card', () => {
  vi.useFakeTimers();
  try {
    const { save, ws } = mount(8);
    button('#test-time-start').click();
    vi.advanceTimersByTime(125000);
    button('#save-test-feedback').click();
    expect(save).not.toHaveBeenCalled();
    button('#test-time-complete').click();
    button('#save-test-feedback').click();
    const [payload] = save.mock.calls[0];
    expect(payload.fields).toEqual({ 测试计时: '02:05 · 已完成' });
    const step = ws.steps[5];
    Object.assign(step.fields, payload.fields);
    step.feedbackGrid!.negative = payload.negative;
    ws.artifacts.saved[8] = cleanGroupArtifact(materializeCard(ws, 5, 8));
    expect(ws.artifacts.saved[8]).toContain('△ 操作卡点');
    expect(ws.artifacts.saved[8]).toContain('02:05 · 已完成');
    expect(() => verifyTestSave(ws.id, ws, payload, [8])).not.toThrow();
    step.fields['测试计时'] = '02:05 · 未完成';
    expect(() => verifyTestSave(ws.id, ws, payload, [8])).toThrow();
  } finally { vi.useRealTimers(); }
});

test('saved improvements hand off to confirmation and assignments are optional, reversible and checked on receipt', async () => {
  const { view, save, ws } = mount(9);
  expect(button('#save-test-improvements').hidden).toBe(true);
  expect(button('#test-use-newIdea').closest('details')).toBeNull();
  fill('P0-0', '单项重试');
  fill('P0-1', '甲 | 乙');
  fill('P0-2', '首轮联调');
  expect(button('#save-test-improvements').hidden).toBe(false);
  expect(button('#btn-confirm-step').disabled).toBe(true);
  button('#save-test-improvements').click();
  const [payload] = save.mock.calls[0];
  expect(payload.fields).toEqual({ 迭代分工: 'P0 | 单项重试 | 甲 ｜ 乙 | 首轮联调' });
  const step = ws.steps[5];
  Object.assign(step.fields, payload.fields);
  const card = cleanGroupArtifact(materializeCard(ws, 5, 9));
  expect(card).toContain('待安排');
  expect(iterationMatches(step, card)).toBe(true);
  expect(iterationMatches(step, card.replace('单项重试', '二次尝试'))).toBe(false);
  delete step.fields['迭代分工'];
  expect(iterationMatches(step, card)).toBe(false);
  button('#test-revert').click();
  button('[data-ok]').click();
  await Promise.resolve();
  expect(field('P0-0').value).toBe('');
  expect(view.dirty()).toBe(false);
});

test('test prompts identify the actual actions and preserve manually edited questions', () => {
  const { ws } = mount(7);
  const step = ws.steps[5];
  ws.steps[3].top3Cards![1].title = '在会议平板提供投屏、录音回放和扬声器自检向导';
  step.fields['测试目标'] = ws.steps[3].fields['最想验证什么'] = '验证用户是否愿意使用';
  expect(materializeCard(ws, 5, 7)).toContain('「录音回放」已成功');
  step.fields['测试目标'] = '能否在两分钟内完成投屏和测试音回放？';
  const html = materializeCard(ws, 5, 7);
  expect(html).toContain('「投屏」已成功');
  expect(html).toContain('「测试音回放」已成功');
  expect(html).toContain('重试');
  step.fields['要问的问题'] = '自己拟定的追问';
  expect(materializeCard(ws, 5, 7)).toContain('自己拟定的追问');
});

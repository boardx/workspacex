// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { prototypeDrawingRequest } from '../web/prototypeChat';
import { researchHistory } from '../web/researchGuidance';
import { appendStepRevisions } from '../web/stepRevision';
import type { StepState } from '../web/types';
import { showToast } from '../web/ui';

vi.mock('../web/ui', () => ({ showToast: vi.fn() }));

beforeEach(() => setLang('zh'));
afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});

function render(index: number, state: object, canEdit = () => true, readOnly = false) {
  const slot = document.createElement('section');
  slot.innerHTML = '<div class="turn"></div>';
  const input = document.createElement('textarea');
  input.readOnly = readOnly;
  input.oninput = vi.fn();
  document.body.replaceChildren(slot, input);
  const step = { fields: {}, notes: [{ value: '之前的提问', reply: '已记录' }], ...state } as StepState;
  appendStepRevisions(slot, input, index, step, canEdit);
  const buttons = Array.from(slot.querySelectorAll('button'));
  return { slot, input, buttons };
}

test.each([
  [0, { fields: { 目标用户: '老师' } }, '修改目标用户', '目标用户：', '老师'],
  [1, { fields: { 访谈对象: '新老师', 想了解什么: '备课' } }, '修改访谈目标', '访谈目标：', '备课'],
  [1, { fields: { 访谈对象: '新老师' } }, '修改访谈对象', '访谈对象：', '新老师'],
  [1, { studentQuestion: '怎么找例题？' }, '修改学生拟题', '学生拟题：', '怎么找例题？'],
  [1, { ready: true, interviews: [{ selectedQuote: '哪一页？' }] }, '修改一句原话', '一句原话：', '哪一页？'],
  [1, { ready: true, activeInterviewId: 'b', interviews: [{ id: 'a', behavior: '走开' }, { id: 'b', behavior: '等待' }] }, '修改观察到的行为', '观察到的行为：', '等待'],
  [2, { fields: { 核心需求: '找到练习' } }, '修改核心需求', '核心需求：', '找到练习'],
  [2, { activePersonaId: 'b', personaCandidates: [{ id: 'a', coreNeed: '材料' }, { id: 'b', coreNeed: '课表' }] }, '修改核心需求', '核心需求：', '课表'],
  [2, { personaConfirmed: true, hmwOriginal: '如何找材料？' }, '修改设计问题', '设计问题改为', '如何找材料？'],
  [3, { ideas: { phase: 'sketch', sketches: ['书签', '共享题库'] } }, '修改上一个点子', '上一个点子改为', '共享题库'],
  [3, { ideas: { phase: 'scamper', sketches: ['书签'], variants: [{ detail: '共享书签' }] } }, '修改上一个点子', '上一个点子改为', '共享书签'],
  [4, { fields: { 原型用途: '生成课程表' } }, '修改原型用途', '原型用途：', '生成课程表'],
  [4, { fields: { 展示图说明: '界面配色' } }, '修改展示图说明', '展示图说明：', '界面配色'],
  [5, { fields: { 测试目标: '能否搜索？' } }, '修改测试目标', '测试目标：', '能否搜索？'],
  [5, { fields: { 现场反馈: '没找到分类' } }, '修改现场反馈', '现场反馈：', '没找到分类'],
  [5, { fields: { 本轮改进: '增加分类' } }, '修改本轮改进', '本轮改进：', '增加分类'],
] as const)('step %s inserts the current value of %s and selects only the value', (index, state, label, prefix, value) => {
  const { input, buttons } = render(index, state);
  const button = buttons.find(b => b.textContent === label)!;
  expect(button.closest('.turn')).toBeTruthy();
  button.click();
  expect(input.value).toBe(prefix + value);
  expect(input.value.slice(input.selectionStart, input.selectionEnd)).toBe(value);
  expect(document.activeElement).toBe(input);
  input.value = '手写草稿';
  button.click();
  expect(input.value).toBe('手写草稿');
  expect(showToast).toHaveBeenCalledWith(expect.any(String), 'warn');
  expect(input.oninput).toHaveBeenCalledOnce();
});

test.each([
  [0, { fields: { 具体场景: '选题' }, candidates: ['甲'] }],
  [1, { fields: { 访谈对象: '老师' }, ready: true }],
  [1, { ready: true, interviews: [{ id: 'a', behavior: '走开' }, { id: 'b', behavior: '等待' }] }],
  [1, { notes: [{ value: '访谈对象怎么改？', guideOnly: true }] }],
  [2, { fields: { 核心需求: '课件' }, personaCandidates: [{ name: '张老师' }] }],
  [2, { hmwOriginal: '如何备课？' }],
  [2, { hmwOriginal: '如何备课？', personaConfirmed: true, hmwChoice: '怎么备课？', confirmed: true }],
  [3, { ideas: { phase: 'scamper', sketches: ['书签'] } }],
  [3, { ideas: { phase: 'sketch', sketches: ['书签'], votes: { '0': 1 } } }],
  [3, { ideas: { phase: 'sketch', sketches: ['书签'] }, selectedTop3Id: '1' }],
  [3, { ideas: { phase: 'vote', sketches: ['书签'] } }],
  [4, { fields: { 原型用途: '画图' }, confirmed: true }],
  [4, { fields: { 原型用途: '画图' }, notes: [] }],
  [5, { fields: { 现场反馈: '支持\n疑问' }, feedbackGrid: { positive: '支持', question: '疑问' } }],
  [5, { fields: { 测试目标: '   ' } }],
] as const)('step %s skips unavailable and locked sources %s', (index, state) => {
  expect(render(index, state).buttons).toHaveLength(0);
});

test('readonly, busy, and detached composers do not accept drafts', () => {
  const fields = { 原型用途: '画图' };
  expect(render(4, { fields }, () => true, true).buttons).toHaveLength(0);
  let busy = false;
  const { input, buttons } = render(4, { fields }, () => !busy);
  busy = true;
  buttons[0].click();
  expect(input.value).toBe('');
  busy = false;
  input.remove();
  buttons[0].click();
  expect(input.value).toBe('');
});

test('after asking for help, revise the selected question without copying guidance into a field', () => {
  const { slot, buttons, input } = render(2, {
    notes: [{ value: '怎么改？', guideOnly: true }],
    personaConfirmed: true, hmwOriginal: '如何备课？', hmwChoice: '怎么找到合适的例题？',
  });
  expect(slot.textContent).toContain('重新选择设计问题');
  buttons[0].click();
  expect(input.value).toBe('设计问题改为怎么找到合适的例题？');
});

test('English labels use the same commands as manual revisions', () => {
  setLang('en');
  for (const [index, state, expected] of [
    [0, { fields: { 目标用户: 'teacher' } }, ['Target User: teacher']],
    [1, { fields: { 访谈对象: 'Alex', 想了解什么: 'prep' }, studentQuestion: 'When?' }, ['Interviewee: Alex', 'Interview Goal: prep', 'Student question: When?']],
    [2, { personaConfirmed: true, hmwOriginal: 'How might we?' }, ['Change the design question to How might we?']],
    [3, { ideas: { phase: 'sketch', sketches: ['library'] } }, ['Change the last idea to library']],
    [4, { fields: { 原型用途: 'plan', 展示图说明: 'a map' } }, ['Prototype Purpose: plan', 'Visual Explanation: a map']],
    [5, { fields: { 测试目标: 'plan', 现场反馈: 'slow', 本轮改进: 'speed' } }, ['Testing Goal: plan', 'Live Feedback: slow', 'Key Improvements: speed']],
  ] as const) {
    const { input, buttons } = render(index, state);
    expect(buttons.map(button => {
      input.value = '';
      button.click();
      return input.value;
    })).toEqual(expected);
  }
});

test('a new design question and reply stay visible above the comparison workbench', () => {
  const slot = document.createElement('div');
  slot.innerHTML = '<p>旧稿</p><div class="turn">旧回复</div><p>新稿</p><div class="turn">新回复</div>';
  researchHistory(slot, {} as StepState, true);
  expect(slot.querySelector('details')?.textContent).toContain('旧回复');
  expect(slot.querySelector(':scope > .turn')?.textContent).toBe('新回复');
});

test.each([
  '怎么生成界面图？', '如何重绘第2格', '这个故事板的配色看不懂', '第2格的内容是用户准备教材',
  '原型用途：生成课程表', '展示图说明：第2格改成暖光', '请把原型用途改为生成界面',
  '把用途改为演示备课流程', '请把上一句改为画图', '请给我一个展示图说明的例子', 'Can you explain frame 2?', 'Prototype Purpose: redraw the model',
  'Visual Explanation: change the background', 'What should I draw?', 'The participant said “redraw it”.',
])('%s stays in discussion in every drawing mode', message => {
  for (const scenario of ['storyboard', '3d-forma', 'ui']) expect(prototypeDrawingRequest(message, scenario)).toBeUndefined();
});

test('specific drawing requests reach the requested image tool', () => {
  expect(prototypeDrawingRequest('请重绘第2格', 'storyboard')).toEqual({ kind: 'frame', index: 1 });
  expect(prototypeDrawingRequest('第2格改成暖光', 'storyboard')).toEqual({ kind: 'frame', index: 1 });
  expect(prototypeDrawingRequest('Redraw frame 12', 'storyboard')).toEqual({ kind: 'frame', index: 11 });
  expect(prototypeDrawingRequest('生成一个 3D 模型', '3d-forma')).toEqual({ kind: 'forma' });
  expect(prototypeDrawingRequest('请帮我生成一张原型图', 'ui')).toEqual({ kind: 'image' });
  expect(prototypeDrawingRequest('change the background to red', 'ui')).toEqual({ kind: 'image' });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { showConfirmDialog, showToast } from '../web/ui';
import type { StepState } from '../web/types';
import { revealTopicAnswer, topicChoices } from '../web/topicChoices';

vi.mock('../web/ui', () => ({ showConfirmDialog: vi.fn(), showToast: vi.fn() }));

beforeEach(() => setLang('zh'));

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function render(candidates = ['甲', '乙', '丙'], extra = {}, group = false) {
  const input = document.createElement('textarea');
  input.id = 'chat-input';
  input.dataset.step = '0';
  const feedback = document.createElement('textarea');
  feedback.className = 'iter-textarea';
  let submit!: (value: string) => Promise<void>;
  const step = { fields: {}, candidates, ...extra } as StepState;
  const act = vi.fn().mockResolvedValue(true);
  const box = topicChoices(step, {
    id: 'test', group, act, busy: false, current: () => step,
    panel: opts => {
      submit = opts.onSubmit;
      return feedback;
    },
  })!;
  document.body.append(input, box);
  return { input, box, submit, feedback, act, buttons: () => Array.from(box.querySelectorAll('button')) };
}

test('distinguishes comparing alternatives from the information needed to decide', () => {
  const { box } = render(['如何应对？', '判断时需要什么信息？', '会考虑哪些替代办法，最后又是怎么决定的？']);
  expect(Array.from(box.querySelectorAll('section strong'), n => n.textContent)).toEqual([
    '命题 1 · 应对方式', '命题 2 · 信息判断', '命题 3 · 替代办法',
  ]);
});

test('only missing fields are inserted with the caret ready for input', () => {
  const { input, buttons } = render([], { fields: { 目标用户: '老师' } });
  const change = vi.fn();
  input.oninput = change;
  buttons()[0].click();
  expect(input.value).toBe('具体场景：\n遇到的问题：');
  expect(input.selectionStart).toBe('具体场景：'.length);
  input.value = '现有草稿';
  buttons()[0].click();
  expect(input.value).toBe('现有草稿');
  expect(change).toHaveBeenCalledOnce();
});

test.each([
  ['zh', '修改研究信息', ['目标用户', '具体场景', '遇到的问题'], '：'],
  ['en', 'Edit research details', ['Target User', 'Specific Context', 'Core Problem'], ': '],
] as const)('reviews all three facts and drafts a labelled correction without sending it (%s)', (lang, edit, labels, separator) => {
  setLang(lang);
  const fields = { 目标用户: '老师', 具体场景: '课前准备', 遇到的问题: '如何更好地备课？' };
  const { input, buttons, box, feedback, act } = render(undefined, { fields }, true);
  const change = vi.fn();
  input.oninput = change;
  feedback.value = '调整候选角度';
  expect(Array.from(box.querySelectorAll('dt'), label => label.textContent)).toEqual(labels);
  expect(Array.from(box.querySelectorAll('dd'), value => value.textContent)).toEqual(Object.values(fields));
  const button = buttons().find(b => b.textContent === edit)!;
  button.click();
  expect(input.value).toBe(labels.map((label, i) => label + separator + Object.values(fields)[i]).join('\n'));
  expect(document.activeElement).toBe(input);
  expect(input.value.slice(input.selectionStart, input.selectionEnd)).toBe('老师');
  input.value = '保留这段话';
  button.click();
  expect(input.value).toBe('保留这段话');
  expect(showToast).toHaveBeenCalledWith(expect.any(String), 'warn');
  expect(feedback.value).toBe('调整候选角度');
  expect(change).toHaveBeenCalledOnce();
  expect(act).not.toHaveBeenCalled();
});

test('keeps missing details blank in the draft and skips editing a chosen topic', () => {
  const { input, buttons } = render(['甲'], { fields: { 遇到的问题: '备课' } });
  buttons().find(b => b.textContent === '修改研究信息')!.click();
  expect(input.value).toBe('目标用户：\n具体场景：\n遇到的问题：备课');
  const chosen = render(['甲'], { chosen: '甲', ready: true });
  expect(chosen.box.textContent).not.toContain('修改研究信息');
  expect(chosen.box.querySelector('[data-rechoose-topic]')).not.toBeNull();
});

test('keep the latest answer above the composer even if the candidate list is taller than the conversation', () => {
  const conversation = document.createElement('div');
  const answer = document.createElement('div');
  conversation.scrollTop = 200;
  vi.spyOn(conversation, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 600, 400));
  const rect = vi.spyOn(answer, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 550, 600, 140));
  revealTopicAnswer(conversation, answer);
  expect(conversation.scrollTop).toBe(406);
  // If the whole answer cannot fit, prioritize its beginning.
  rect.mockReturnValue(new DOMRect(0, 300, 600, 650));
  revealTopicAnswer(conversation, answer);
  expect(conversation.scrollTop).toBe(594);
});

test('new propositions bring the first choose button into the conversation alongside the reply', () => {
  const viewport = new DOMRect(0, 330, 640, 459);
  const conversation = document.createElement('div');
  const answer = document.createElement('div');
  const firstChoice = document.createElement('button');
  vi.spyOn(conversation, 'getBoundingClientRect').mockReturnValue(viewport);
  vi.spyOn(answer, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 690, 640, 98));
  const choice = vi.spyOn(firstChoice, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 953, 104, 34));
  revealTopicAnswer(conversation, answer, firstChoice);
  expect(answer.getBoundingClientRect().top - conversation.scrollTop).toBeGreaterThan(viewport.top);
  expect(firstChoice.getBoundingClientRect().bottom - conversation.scrollTop).toBeLessThan(viewport.bottom);
  // Longer text can force a trade-off on a short screen. Keep the action reachable.
  conversation.scrollTop = 0;
  choice.mockReturnValue(new DOMRect(0, 1160, 104, 34));
  revealTopicAnswer(conversation, answer, firstChoice);
  expect(firstChoice.getBoundingClientRect().bottom - conversation.scrollTop).toBeLessThan(viewport.bottom);
});

test('unmarking a filtered option retains focus and original option indices', () => {
  const { box, act } = render();
  const filter = box.querySelector('button')!;
  const rows = Array.from(box.querySelectorAll('section'));
  const mark = (i: number) => rows[i].querySelector<HTMLButtonElement>('[aria-pressed]')!.click();
  mark(1);
  mark(2);
  filter.click();
  expect(rows[0].hidden).toBe(true);
  mark(1);
  expect(document.activeElement).toBe(filter);
  rows[2].querySelector('button')!.click();
  expect(act).toHaveBeenCalledWith({ action: 'choose_topic', index: 2 }, [0]);
  mark(2);
  expect(rows.every(row => !row.hidden)).toBe(true);
});

test.each([[true, 'Custom topic: '], [false, 'Custom proposition: ']] as const)(
  'uses an editable English draft with the correct protocol (group=%s)', (group, prefix) => {
    setLang('en');
    const { input, buttons } = render(['Try\nthis'], {}, group);
    const adapt = buttons().find(b => b.textContent === 'Adapt')!;
    adapt.click();
    expect(input.value).toBe(prefix + 'Try this');
    expect(input.selectionStart).toBe(prefix.length);
    expect(input.selectionEnd).toBe(input.value.length);
    input.value = 'Notes';
    adapt.click();
    expect(input.value).toBe('Notes');
  },
);

test('copy uses plain text and selects the chosen text if access is denied', async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  render().buttons().find(b => b.textContent === '复制')!.click();
  expect(writeText).toHaveBeenCalledWith('甲');
  render([], { chosen: '<chosen>', ready: true }).buttons()[0].click();
  await vi.waitFor(() => expect(window.getSelection()?.toString()).toBe('<chosen>'));
});

test('cannot choose while a recording or an upload is awaiting its first text', () => {
  const { box, feedback, act } = render();
  const mic = document.createElement('button');
  mic.className = 'iter-mic-btn is-recording';
  box.append(mic);
  const choose = box.querySelector<HTMLButtonElement>('[data-pick-candidate="0"]')!;
  choose.click();
  mic.remove();
  feedback.setAttribute('aria-busy', 'true');
  choose.click();
  expect(act).not.toHaveBeenCalled();
  expect(showToast).toHaveBeenCalledTimes(2);
});

test('cancel or navigating away during a confirmation never submits an action', async () => {
  const { box, feedback, submit, act } = render(['甲', '乙', '丙', '丁']);
  feedback.value = '还有想法';
  vi.mocked(showConfirmDialog).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  box.querySelector<HTMLButtonElement>('[data-pick-candidate="3"]')!.click();
  const pending = submit(feedback.value);
  box.remove();
  await pending;
  expect(showConfirmDialog).toHaveBeenCalledTimes(2);
  expect(act).not.toHaveBeenCalled();
});

test('return to the feedback after failure and flag unchanged results after retry', async () => {
  const { box, feedback, submit, act } = render();
  const heading = box.querySelector<HTMLElement>('[data-topic-heading]')!;
  heading.scrollIntoView = feedback.scrollIntoView = vi.fn();
  act.mockResolvedValueOnce(false);
  await submit('test');
  expect(document.activeElement).toBe(feedback);
  await submit('test');
  expect(document.activeElement).toBe(heading);
  expect(showToast).toHaveBeenCalledWith(expect.stringContaining('没有变化'), 'warn');
});

test('group context is inserted as an editable draft without overwriting discussion', () => {
  const step = {fields: { 目标用户: '读者' }} as unknown as StepState;
  const box = topicChoices(step, {
    id: 'group', group: false, description: '空座标记不清楚', busy: false,
    current: () => step, act: vi.fn(), panel: () => document.createElement('div'),
  })!;
  const input = document.createElement('textarea');
  input.id = 'chat-input';
  input.dataset.step = '0';
  document.body.append(box, input);
  const cite = box.querySelector<HTMLButtonElement>('[data-cite-description]')!;
  cite.click();
  expect(input.value).toBe('具体场景：\n遇到的问题：空座标记不清楚');
  input.value = '我的草稿';
  cite.click();
  expect(input.value).toBe('我的草稿');
});

test('local users know when choosing also confirms, and must consent to reopen', async () => {
  const draft = render();
  expect(draft.box.querySelector('[data-pick-candidate]')!.textContent).toContain('选用并确认');
  const { box, act } = render(['甲','乙'], { chosen: '甲', ready: true, confirmed: true });
  const reopen = box.querySelector<HTMLButtonElement>('[data-rechoose-topic]')!;
  vi.mocked(showConfirmDialog).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  reopen.click();
  await Promise.resolve();
  expect(act).not.toHaveBeenCalled();
  reopen.click();
  await vi.waitFor(() => expect(act).toHaveBeenCalledWith({action:'rechoose_topic'}, []));
});

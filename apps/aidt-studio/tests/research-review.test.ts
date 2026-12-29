// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { bindGuidePreview } from '../web/interviewGuidePanel';
import { questionPanel } from '../web/personaQuestion';
import { appendQuestionPreview, collapsePersonaBlanks, personaSource, sharedPersonaContext } from '../web/personaCards';
import { voteUi } from '../web/step4Vote';
import type { InterviewRecord, PersonaCandidate, StepState, Workshop } from '../web/types';

afterEach(() => {
  vi.restoreAllMocks();
  voteUi.reopened = undefined;
  document.body.replaceChildren();
  setLang('zh');
});

test('guide preview has one version and one current confirmation handler even after iframe reuse', () => {
  setLang('zh');
  const app = document.body;
  app.innerHTML = '<button data-confirm-guide></button><section data-artifact="1"><div class="artifact-head"></div><iframe></iframe></section>';
  const step = { guideVersion: 2, ready: false };
  const ws = { steps: [{}, step] } as Workshop;
  const confirm = vi.fn();
  app.querySelector('button')!.onclick = confirm;
  const frame = app.querySelector('iframe')!;
  frame.srcdoc = '<article><div contenteditable="true">上次发生了什么？</div></article>';
  bindGuidePreview(app, ws, true);
  expect(app.querySelector<HTMLButtonElement>('[data-confirm-preview]')!.disabled).toBe(true);
  bindGuidePreview(app, ws, false);
  expect(app.querySelectorAll('[data-confirm-preview]')).toHaveLength(1);
  app.querySelector<HTMLButtonElement>('[data-confirm-preview]')!.click();
  expect(confirm).toHaveBeenCalledOnce();
  expect(app.querySelector('.guide-actions')?.textContent).toContain('草稿 V2');
  step.ready = true;
  bindGuidePreview(app, ws, false);
  expect(app.querySelector('.guide-actions')?.textContent).toContain('已确认 V2');
  expect(app.querySelector('[data-confirm-preview]')).toBeNull();
  expect(app.querySelector('iframe')).toBe(frame);
});

const people = [
  { id: '1', name: '居民', coreNeed: '归还后确认接收', scene: '关门后', barrier: '无人值守' },
  { id: '2', name: '借用者', coreNeed: '确认可借', scene: '关门后', barrier: '无人值守' },
] as PersonaCandidate[];

test('the formula follows the chosen audience and a single rewrite is editable without changing the original set', () => {
  setLang('zh');
  const choose = vi.fn();
  const step = { personaCandidates: people, fields: {}, hmwOriginal: '原稿', hmwRewrites: ['甲', '乙', '丙'] } as StepState;
  const box = questionPanel(step, false, choose);
  document.body.append(box);
  expect(box.querySelector('details')?.open).toBe(false);
  const select = box.querySelector('select')!;
  expect(box.querySelector('p')?.textContent).toContain(people[0].coreNeed);
  select.value = '2';
  select.dispatchEvent(new Event('change'));
  expect(box.querySelector('p')?.textContent).toContain('确认可借');
  expect(box.querySelector('p')?.textContent).not.toContain('归还后确认接收');
  expect(box.querySelectorAll('[data-pick-hmw]')).toHaveLength(4);
  const row = box.querySelectorAll('.question-row')[2];
  row.querySelector<HTMLButtonElement>('button:last-child')!.click();
  const editor = row.querySelector('textarea')!;
  expect(editor.value).toBe('乙');
  expect(document.activeElement).toBe(editor);
  editor.value = ' 谁能确认已经收到？ ';
  row.querySelector('button')!.click();
  expect(choose).toHaveBeenCalledWith('谁能确认已经收到？');
  expect(step.hmwRewrites).toEqual(['甲', '乙', '丙']);
  expect(box.querySelectorAll('[data-pick-hmw]')).toHaveLength(3);
});

test('opening a question card preserves the persona frame and identity folding never affects filled fields', () => {
  const panel = document.createElement('div');
  panel.innerHTML = '<section data-artifact="3"><iframe></iframe></section>';
  const frame = panel.querySelector('iframe');
  const indexes = [3];
  appendQuestionPreview(panel, '<section data-artifact="4"></section>', indexes);
  expect(panel.querySelector('iframe')).toBe(frame);
  expect(indexes).toEqual([3, 4]);
  const doc = document.implementation.createHTMLDocument('');
  doc.body.innerHTML = '<div class="identity-grid"><label class="field"><div data-field="姓名">青</div></label><label class="field"><div data-field="年龄">未设定</div></label></div>';
  const resize = vi.fn();
  collapsePersonaBlanks(doc, resize);
  const labels = doc.querySelectorAll('label');
  expect(labels[0].style.display).toBe('');
  expect(labels[1].style.display).toBe('none');
  const button = doc.querySelector('button')!;
  expect(button.textContent).toContain('1');
  button.click();
  expect(resize).toHaveBeenCalledOnce();
  expect(labels[1].style.display).toBe('');
});

test('shared context and evidence are displayed without inferring a source from a shared scene', () => {
  const shared = sharedPersonaContext(document.body, people);
  expect(shared).toEqual({ scene: '关门后', barrier: '无人值守' });
  const record = { interviewee: '受访者 01', selectedQuote: '还了吗？', behavior: '再次询问' } as InterviewRecord;
  expect(personaSource(people[0], [record])).toBeUndefined();
  const candidate = { ...people[0], sourceQuote: record.selectedQuote, sourceObservation: record.behavior };
  expect(personaSource(candidate, [record])?.textContent).toContain('再次询问');
  expect(personaSource(candidate, [record, { ...record, interviewee: '其他' }])).toBeUndefined();
});

test.each([true, false])('only an explicit vote revision may reopen the current snapshot (text only %s)', async requiresVoteNotes => {
  const step = { ideas: { requiresVoteNotes }, confirmed: true } as StepState;
  const box = document.createElement('div');
  box.innerHTML = '<p></p>';
  document.body.append(box);
  const render = vi.fn();
  voteUi.bind(box, step, false, () => true, render);
  expect(voteUi.locked(step)).toBe(true);
  const reopen = box.querySelector<HTMLButtonElement>('[data-reopen-vote]')!;
  reopen.click();
  document.querySelector<HTMLButtonElement>('[data-cancel]')!.click();
  await Promise.resolve();
  expect(voteUi.revision(step)).toEqual({});
  expect(render).not.toHaveBeenCalled();
  reopen.click();
  document.querySelector<HTMLButtonElement>('[data-ok]')!.click();
  await Promise.resolve();
  expect(voteUi.revision(step)).toEqual({ reopen: true });
  expect(voteUi.locked(step)).toBe(false);
  expect(voteUi.locked({ ...step })).toBe(true);
  expect(render).toHaveBeenCalledOnce();
});

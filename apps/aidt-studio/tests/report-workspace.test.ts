// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { reportButtons } from '../web/reportReview';
import { bindReportEditor, bindReportFact, mountReportPreview, reportFactPrompt } from '../web/reportWorkspace';
import type { Workshop } from '../web/types';

const el = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
beforeEach(() => setLang('zh'));
afterEach(() => {
  sessionStorage.clear();
  document.body.replaceChildren();
});

function factForm() {
  document.body.innerHTML = `<div id="fact-card"><textarea id="fact-input"></textarea><small id="fact-hint"></small>
    <button id="btn-save-fact"></button><button id="btn-skip-fact"></button></div>
    <button id="btn-gen-fast"></button><button id="btn-gen-ai" disabled></button>`;
  const source = { id: 'g', report: { facts: {} } } as Workshop;
  let current = source;
  const request = vi.fn(async (value: string) => ({
    ...source, report: { ...source.report, facts: { '2.1': value } },
  } as Workshop));
  const refresh = vi.fn(), error = vi.fn();
  const submit = bindReportFact(document.body, '2.1', source, {
    request, current: () => current, refresh, error, accept: updated => { current = updated; },
  });
  return {
    input: document.querySelector('textarea')!, submit, request, error, refresh,
    current: () => current, changeGroup: () => { current = { ...source, id: 'other' }; },
  };
}

test('fact prompts use the actual team and distinguish pilot details from evidence', () => {
  expect(reportFactPrompt('2.1', '小林')).toContain('小林');
  expect(reportFactPrompt('4.6')).toContain('试用');
  expect(reportFactPrompt('5.2')).toContain('证据');
  setLang('en');
  expect(reportFactPrompt('2.1')).toContain('responsibilities');
});

test('blank fact focuses the field and explains how to defer it', async () => {
  const form = factForm();
  form.input.value = ' ';
  el('#btn-save-fact').click();
  expect(form.request).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(form.input);
  expect(el('#fact-hint').textContent).toContain('标为待补');
  el('#btn-skip-fact').click();
  await vi.waitFor(() => expect(form.refresh).toHaveBeenCalledOnce());
  expect(form.current().report.facts['2.1']).toBe('待补');
});

test('prevent duplicate writes and reject mismatching acknowledgements or switched groups', async () => {
  const form = factForm();
  form.input.value = '真实分工';
  form.request.mockResolvedValueOnce(form.current());
  el('#btn-save-fact').click();
  el('#btn-save-fact').click();
  expect(el('#btn-gen-fast').disabled).toBe(true);
  expect(form.request).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(form.error).toHaveBeenCalledOnce());
  expect(form.input.value).toBe('真实分工');
  expect(el('#btn-gen-fast').disabled).toBe(false);
  expect(el('#btn-gen-ai').disabled).toBe(true);
  const result = form.submit();
  form.changeGroup();
  expect(await result).toBe(false);
  expect(form.current().id).toBe('other');
  expect(form.refresh).not.toHaveBeenCalled();
});

test('generation waits for pending facts, keeps the draft on error and proceeds unchanged if blank', async () => {
  const form = factForm();
  expect(await form.submit()).toBe(true);
  expect(form.request).not.toHaveBeenCalled();
  form.input.value = '试点分工';
  form.request.mockRejectedValueOnce(new Error('offline'));
  expect(await form.submit()).toBe(false);
  expect(form.input.value).toBe('试点分工');
  expect(await form.submit()).toBe(true);
  expect(form.current().report.facts['2.1']).toBe('试点分工');
  expect(form.input.value).toBe('');
  expect(form.refresh).not.toHaveBeenCalled();
});

function preview(group: string) {
  document.body.replaceChildren();
  const frame = document.createElement('iframe');
  mountReportPreview(document.body, group, frame);
  const doc = frame.contentDocument!;
  doc.body.innerHTML = `<div class="rep-doc"><section class="rep-cover"></section>
    <section><div class="rep-sec-head"><h2><span class="rep-sec-num">01</span>研究</h2></div></section></div>`;
  const scrollTo = vi.fn();
  doc.defaultView!.scrollTo = scrollTo;
  Object.defineProperty(frame, 'clientWidth', { value: 428 });
  frame.dispatchEvent(new Event('load'));
  const select = document.querySelector('select')!;
  return {
    select, doc, scrollTo,
    choose() { select.value = '1'; select.dispatchEvent(new Event('change')); },
  };
}

test('build a chapter picker from actual sections and navigate inside the preview', () => {
  const p = preview('g');
  expect(Array.from(p.select.options, option => option.text)).toEqual(['封面', '01 · 研究']);
  p.scrollTo.mockClear();
  p.choose();
  expect(p.scrollTo).toHaveBeenCalledOnce();
});

test('toggle actual size and fit width without changing the report markup', () => {
  const { doc } = preview('g');
  const previous = doc.body.innerHTML;
  el('#rep-zoom').click();
  expect(doc.documentElement.style.zoom).toBe('1');
  el('#rep-zoom').click();
  expect(doc.documentElement.style.zoom).toBe('0.5');
  expect(doc.body.innerHTML).toBe(previous);
});

test('restore the last selected section only within the same workshop', () => {
  preview('g').choose();
  expect(preview('other').select.value).toBe('0');
  expect(preview('g').select.value).toBe('1');
});

function editorForm() {
  const original = '# 结论';
  document.body.innerHTML = reportButtons({ markdown: original, confirmed: false, facts: {} }, true, false)
    + '<p id="rep-pdf-status"></p><textarea></textarea>';
  const input = document.querySelector('textarea')!;
  input.value = original;
  const save = vi.fn();
  bindReportEditor(document.body, input, original, save);
  return {
    save, input,
    edit(value: string) { input.value = value; input.dispatchEvent(new Event('input')); },
  };
}

test('save through a button or keyboard and ignore an active composition', () => {
  const { input, save, edit } = editorForm();
  expect(el('#rep-save').disabled).toBe(true);
  edit('新结论');
  el('#rep-save').click();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, isComposing: true }));
  expect(save).toHaveBeenCalledOnce();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', metaKey: true }));
  expect(save).toHaveBeenCalledTimes(3);
});

test('reverting requires confirmation and restores the last saved text', async () => {
  const { input, save, edit } = editorForm();
  edit('临时修改');
  el('#rep-revert').click();
  el('[data-cancel]').click();
  await Promise.resolve();
  expect(input.value).toBe('临时修改');
  el('#rep-revert').click();
  el('[data-ok]').click();
  await Promise.resolve();
  expect(input.value).toBe('# 结论');
  expect(el('#rep-revert').disabled).toBe(true);
  expect(save).not.toHaveBeenCalled();
});

test('blank reports cannot be previewed, downloaded, saved or confirmed', () => {
  const { edit } = editorForm();
  edit('  ');
  for (const action of ['confirm', 'save', 'toggle', 'pdf', 'md']) expect(el('#rep-' + action).disabled).toBe(true);
  expect(el('#rep-pdf-status').textContent).toContain('正文不能为空');
  expect(el('#rep-revert').disabled).toBe(false);
  edit('有效内容');
  expect(el('#rep-md').disabled).toBe(false);
  expect(el('#rep-pdf').disabled).toBe(false);
});

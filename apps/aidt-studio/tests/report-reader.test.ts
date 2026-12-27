// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { downloadMarkdown, exportingReport, withReportExport } from '../web/reportDownloads';
import { bindReportFact, mountReportPreview } from '../web/reportWorkspace';
import type { Workshop } from '../web/types';

const el = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
beforeEach(() => setLang('zh'));
afterEach(() => {
  document.body.replaceChildren();
  sessionStorage.clear();
});

function facts(source = { id: 'g', report: { facts: { '2.1': '<b>观察</b>', '4.6': '待补' } } } as Workshop) {
  document.body.innerHTML = `<div id="fact-card"><textarea id="fact-input">下一项草稿</textarea>
    <small id="fact-hint"></small><button id="btn-save-fact"></button><button id="btn-skip-fact"></button></div>
    <button id="btn-gen-fast"></button><button id="btn-gen-ai" disabled></button>`;
  const request = vi.fn(async (value: string, key: string) => ({
    ...source, report: { ...source.report, facts: { ...source.report.facts, [key]: value } },
  }));
  const refresh = vi.fn(), error = vi.fn();
  const submit = bindReportFact(document.body, '5.2', source, {
    current: () => source, request, accept: vi.fn(), refresh, error,
  });
  return { source, request, submit, refresh, error };
}

test('a report rerender keeps the active correction separate from the next fact until cancel or save', async () => {
  const { source } = facts();
  el('[data-fact-edit="4.6"]').click();
  el('#fact-correction').value = '改为两次试点';
  el('#fact-correction').dispatchEvent(new Event('input'));
  facts({ ...source, id: 'other' });
  expect(el('#fact-correction')).toBeNull();
  facts(source);
  expect(el('#report-facts').hasAttribute('open')).toBe(true);
  expect(el('#fact-correction').value).toBe('改为两次试点');
  expect(el('#fact-input').value).toBe('下一项草稿');
  expect(el('#btn-gen-fast').disabled).toBe(true);
  el('#save-correction + button').click();
  expect(el('#btn-gen-fast').disabled).toBe(false);
  facts(source);
  expect(el('#fact-correction')).toBeNull();
  el('[data-fact-edit="4.6"]').click();
  expect(el('#fact-correction').value).toBe('待补');
  el('#fact-correction').value = '修正稿';
  el('#fact-correction').dispatchEvent(new Event('input'));
  const { request, refresh } = facts(source);
  el('#save-correction').click();
  await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(request).toHaveBeenCalledWith('修正稿', '4.6');
  facts(source);
  expect(el('#fact-correction')).toBeNull();
});

test('deferring a nonblank draft requires confirmation', async () => {
  const { request } = facts();
  el('#btn-skip-fact').click();
  el('[data-cancel]').click();
  await Promise.resolve();
  expect(request).not.toHaveBeenCalled();
  expect(el('#fact-input').value).toBe('下一项草稿');
  el('#btn-skip-fact').click();
  el('[data-ok]').click();
  await vi.waitFor(() => expect(request).toHaveBeenCalledWith('待补', '5.2'));
});

test('review displays saved facts and TBD as text without interpreting markup', () => {
  facts();
  expect(el('#report-facts').textContent).toContain('<b>观察</b>');
  expect(el('#report-facts b')).toBeNull();
  expect(el('#report-facts div:last-child p').textContent).toBe('待补');
});

test('correct one fact without losing the next draft, including retry after failure', async () => {
  const { request, refresh, error, submit } = facts();
  el('#report-facts summary').click();
  el('[data-fact-edit="4.6"]').click();
  expect(await submit()).toBe(false);
  el('#fact-correction').value = '试点两场';
  request.mockRejectedValueOnce(new Error('offline'));
  el('#save-correction').click();
  await vi.waitFor(() => expect(error).toHaveBeenCalledOnce());
  expect(el('#fact-correction').value).toBe('试点两场');
  el('#save-correction').click();
  await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(request).toHaveBeenLastCalledWith('试点两场', '4.6');
  expect(el('#fact-input').value).toBe('下一项草稿');
});

function preview() {
  const frame = document.createElement('iframe');
  mountReportPreview(document.body, 'g', frame);
  const doc = frame.contentDocument!;
  const win = frame.contentWindow!;
  doc.body.innerHTML = '<div class="rep-doc"><section>封面</section><section>名额 A</section><section>名额 B</section></div>';
  Object.defineProperty(frame, 'clientWidth', { value: 428 });
  let y = 0;
  Object.defineProperty(win, 'scrollY', { get: () => y });
  win.scrollTo = vi.fn((_x: number, top: number) => { y = top; });
  win.scrollBy = vi.fn();
  doc.querySelectorAll('section').forEach((node, index) => {
    node.getBoundingClientRect = () => {
      const height = Number(doc.documentElement.style.zoom || 1) * 1000;
      return { top: index * height - y, height } as DOMRect;
    };
  });
  frame.dispatchEvent(new Event('load'));
  const scroll = (top: number) => { win.scrollTo(0, top); doc.dispatchEvent(new Event('scroll')); };
  return { doc, win, scroll };
}

test('manual scrolling updates navigation and stored chapter', () => {
  const { scroll } = preview();
  scroll(1080);
  expect(el('#rep-chapter').value).toBe('2');
  expect(sessionStorage.getItem('aidt.report.chapter.g')).toBe('2');
  scroll(560);
  expect(el('#rep-chapter').value).toBe('1');
});

test('previous and next navigate to adjacent chapters only', () => {
  const { win } = preview();
  expect(el('#rep-prev-chapter').disabled).toBe(true);
  el('#rep-next-chapter').click();
  el('#rep-next-chapter').click();
  expect(win.scrollY).toBe(1000);
  expect(el('#rep-next-chapter').disabled).toBe(true);
  el('#rep-prev-chapter').click();
  expect(win.scrollY).toBe(500);
});

test('zoom retains proportional reading position within the current section', () => {
  const { win, scroll } = preview();
  scroll(620);
  el('#rep-zoom').click();
  expect(win.scrollY).toBe(1240);
  el('#rep-zoom').click();
  expect(win.scrollY).toBe(620);
});

test('find literal text in both directions without mutating report markup', () => {
  const { doc } = preview();
  const body = doc.body.innerHTML;
  const range = doc.createRange();
  Object.defineProperty(Object.getPrototypeOf(range), 'getBoundingClientRect', { value: () => ({ top: 100 }) });
  el('#rep-find').click();
  const input = el('#rep-search');
  input.value = '名额';
  const enter = (shiftKey: boolean) => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey }));
  enter(false);
  expect(doc.getSelection()?.toString()).toBe('名额');
  expect(el('#rep-search-status').textContent).toBe('1 / 2');
  enter(true);
  expect(el('#rep-search-status').textContent).toBe('2 / 2');
  input.value = '.*';
  input.dispatchEvent(new Event('input'));
  enter(false);
  expect(el('#rep-search-status').textContent).toBe('没有匹配项');
  expect(doc.body.innerHTML).toBe(body);
});

test('Escape closes find before collapsing the expanded reader, even from the frame', () => {
  const { doc } = preview();
  el('#rep-expand').click();
  el('#rep-find').click();
  const escape = () => doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  escape();
  expect(el('.report-search').hidden).toBe(true);
  expect(el('#rep-expand').getAttribute('aria-pressed')).toBe('true');
  escape();
  expect(el('#rep-expand').getAttribute('aria-pressed')).toBe('false');
});

test('export lock is per workshop, restores controls on failure and leaves disabled controls alone', async () => {
  document.body.innerHTML = '<button id="btn-gen-fast"></button><button id="btn-gen-ai" disabled></button>';
  const duplicate = vi.fn();
  await expect(withReportExport('g', document.body, async () => {
    expect(exportingReport('g')).toBe(true);
    expect(exportingReport('other')).toBe(false);
    expect(el('#btn-gen-fast').disabled).toBe(true);
    await withReportExport('g', document.body, duplicate);
    throw new Error('retry');
  })).rejects.toThrow('retry');
  expect(duplicate).not.toHaveBeenCalled();
  expect(exportingReport('g')).toBe(false);
  expect(el('#btn-gen-fast').disabled).toBe(false);
  expect(el('#btn-gen-ai').disabled).toBe(true);
});

test('invalid success payloads and HTTP errors never become Markdown files', async () => {
  for (const body of ['  ', '<!DOCTYPE html>login', '<html>login']) {
    await expect(downloadMarkdown(new Response(body), 'g')).rejects.toThrow('有效的 Markdown');
  }
  const headers = { 'Content-Type': 'application/json' };
  await expect(downloadMarkdown(new Response('{}', { headers }), 'g')).rejects.toThrow('有效的 Markdown');
  await expect(downloadMarkdown(new Response('{"error":"offline"}', { status: 500 }), 'g')).rejects.toThrow('offline');
  expect(document.querySelector('a')).toBeNull();
});

// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { setLang } from '../web/i18n';
import { completedWorkshopSteps, workshopSteps } from '../web/groupProgress';
import { reportSummary, exportPdf, latestDelivery, mountDelivery, canPackagePrototype } from '../web/reportDelivery';
import { markdownPackage } from '../web/reportDownloads';
import { bindReportFact } from '../web/reportWorkspace';
import { bindTextNavigation, previewChapters } from '../web/reportNavigation';
import { showToast } from '../web/ui';
import type { Workshop } from '../web/types';

const sample = (id: string) => ({
  id, steps: [{}, { fields: {} }, {}, {}, { customPrototypeImage: 'data:image/png;base64,YWJj' }, {}],
  report: { markdown: '# 社区花园', generatedAt: '2026-12-29', confirmed: false, facts: {} },
}) as unknown as Workshop;

beforeEach(() => {
  setLang('zh');
  sessionStorage.clear();
  document.body.innerHTML = '<div id="report-body"><button id="rep-pdf"></button><button id="rep-md"></button><p id="rep-pdf-status">待确认</p></div>';
});

test('a confirmed report contributes exactly one step, independently of file export', () => {
  expect(completedWorkshopSteps(6, false)).toBe(6);
  expect(completedWorkshopSteps(6, true)).toBe(workshopSteps);
  expect(completedWorkshopSteps(0, false)).toBe(0);
});

test('PDF failure remains visible after confirmation, offers retry and Markdown, and is scoped to one report version', async () => {
  const ws = sample('garden');
  const body = document.querySelector<HTMLElement>('#report-body')!;
  const retry = vi.fn(), md = vi.fn();
  body.querySelector('#rep-pdf')!.addEventListener('click', retry);
  body.querySelector('#rep-md')!.addEventListener('click', md);
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await exportPdf(ws, document.body, async () => { throw Error('aidt-pdf'); }, true);
  log.mockRestore();
  ws.report.confirmed = true;
  mountDelivery(body, ws);
  const error = body.querySelector<HTMLElement>('[role=alert]')!;
  expect(error.textContent).toContain('PDF 未保存');
  expect(error.textContent).not.toContain('aidt-pdf');
  expect(body.querySelector('#rep-pdf-status')!.textContent).toBe('待确认');
  error.querySelectorAll('button').forEach(el => el.click());
  expect(retry).toHaveBeenCalledOnce();
  expect(md).toHaveBeenCalledOnce();
  expect(latestDelivery(sample('other'))).toBeUndefined();
  expect(sessionStorage.getItem('aidt.report.pdf.garden')).not.toContain('社区花园');
  await exportPdf(ws, document.body, async () => {}, false);
  expect(latestDelivery(ws)?.state).toBe('started');
  expect(body.querySelector('[role=alert]')).toBeNull();
  await exportPdf(ws, document.body, async () => {}, true);
  expect(latestDelivery(ws)?.state).toBe('saved');
  ws.report.markdown = '# 另一份内容';
  expect(latestDelivery(ws)).toBeUndefined();
});

test('Markdown ZIP contains a relative link to the selected prototype and never fetches a URL', async () => {
  const ws = sample('image');
  expect(canPackagePrototype(ws)).toBe(true);
  const img = { heroProtoImg: ws.steps[4].customPrototypeImage!, selectedVer: undefined, is3dPrimary: false, selectedForma: undefined };
  const result = await markdownPackage('正文', img);
  const data = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = reject;
    reader.readAsArrayBuffer(result);
  });
  const files = unzipSync(new Uint8Array(data));
  expect(strFromU8(files['report.md'])).toContain('](images/prototype.png)');
  expect(strFromU8(files['images/prototype.png'])).toBe('abc');
  await expect(markdownPackage('正文', { ...img, heroProtoImg: 'https://example.org/x.png' })).rejects.toThrow();
});

test('review distinguishes pending facts and preserves draft text when adding an evidence field', () => {
  document.body.innerHTML = '<div id="fact-card"><textarea id="fact-input"></textarea><small id="fact-hint"></small><button id="btn-save-fact"></button><button id="btn-skip-fact"></button></div>';
  const source = sample('facts');
  source.report.facts = { '2.1': '记录员', '4.6': '待补' };
  bindReportFact(document.body, '5.2', source, {
    current: () => source, request: vi.fn(), accept: vi.fn(), error: vi.fn(), refresh: vi.fn(),
  });
  expect(document.querySelector('summary')!.textContent).toContain('已填 1 项，待补 1 项');
  document.querySelector<HTMLButtonElement>('#report-facts > button')!.click();
  expect(document.querySelector<HTMLElement>('[data-complete]')!.hidden).toBe(true);
  const input = document.querySelector('textarea')!;
  input.value = '已观察';
  document.querySelectorAll<HTMLButtonElement>('.evidence-prompts button')[2].click();
  expect(input.value).toBe('已观察\n证据来源：');
});

test('preview offers narrative headings and the editor can seek and search inside them', () => {
  document.body.innerHTML = '<div class="rep-doc"><section>封面</section><section><div class="rep-narrative"><h2>背景</h2><h2>反馈</h2></div></section></div><textarea></textarea>';
  const menu = document.createElement('select');
  expect(previewChapters(document, menu)).toHaveLength(4);
  expect(menu.options[3].text).toBe('反馈');
  const editor = document.querySelector('textarea')!;
  editor.value = '# 项目\n## 背景\n用户\n## 反馈\n操作';
  bindTextNavigation(editor, 'search');
  const select = document.querySelector('select')!;
  select.selectedIndex = 2;
  select.dispatchEvent(new Event('change'));
  expect(editor.selectionStart).toBe(editor.value.indexOf('## 反馈'));
  document.querySelector('input')!.value = '操作';
  document.querySelector('button')!.click();
  expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe('操作');
});

test('identical notifications coalesce without discarding other messages', () => {
  showToast('已保存');
  showToast('已保存');
  showToast('未就绪', 'warn');
  expect(document.querySelectorAll('.toast')).toHaveLength(2);
});

test('missing materials are named without counting a discovery card that has no interview evidence', () => {
  const ws = sample('check-list');
  ws.artifacts = { saved: Array(10).fill('<article>saved</article>'), drafts: [] };
  ws.artifacts.saved[6] = null;
  ws.report.markdown = '成员名单及专业背景待补。';
  const text = reportSummary(ws);
  expect(text).toContain('8 张成果卡');
  for (const title of ['用户发现卡', '原型展示板', '成员名单', '专业背景']) expect(text).toContain(title);
  expect(text).not.toContain('迭代记录卡');
});

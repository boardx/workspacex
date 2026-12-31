import { beforeEach, expect, test } from 'vitest';
import { CloudAidtWorkshopStore, createStarterWorkshop } from '../../web/lib/aidt/cloud-aidt-store';
import { setLang } from '../web/i18n';
import { buildIllustratedReportPdfHtml } from '../web/reportBuilder';
import { reportPages } from '../web/reportPdf';
import { reportButtons, reportChange, reportState, reportStatus, reportSubtasks } from '../web/reportReview';
import type { Workshop } from '../web/types';
import { workshopProgress } from '../web/workshopProgress';

beforeEach(() => setLang('zh'));

test('active steps 06 and 07 keep their checkmarks until report text is changed', () => {
  const workshop = createStarterWorkshop() as unknown as Workshop;
  workshop.steps[5].confirmed = true;
  workshop.report = { ...workshop.report, markdown: '# 结果', confirmed: true, archived: false };
  const progress = (page: number, dirty = false) => workshopProgress(workshop, page, () => true, () => '测试', dirty);
  expect(progress(5)).toContain('hex-test is-current is-done');
  expect(progress(7)).toContain('hex-test is-done');
  expect(progress(7)).toContain('dt-mini-report is-current is-done');
  expect(progress(7, true)).not.toContain('dt-mini-report is-current is-done');
  expect(progress(7, true)).toContain('hex-test is-done');
});

test('generation leaves one task open, confirmation completes it, archive is independent and both survive reload', () => {
  const workshop = createStarterWorkshop();
  const { id } = workshop;
  workshop.steps.forEach(step => { step.confirmed = true; });
  const store = new CloudAidtWorkshopStore(workshop);
  const report = store.generateReport(id)!.report;
  expect(reportSubtasks(report, false, false).map(s => s.done)).toEqual([true, true, false]);
  expect(reportButtons(report, false, false)).toContain('确认报告');
  expect(reportButtons(report, false, false)).not.toContain('归档报告');
  expect(buildIllustratedReportPdfHtml(workshop as unknown as Workshop)).toContain('6/7');
  const markdown = report.markdown!;
  store.updateReport(id, reportChange(report, markdown, 'confirm')!);
  const reload = new CloudAidtWorkshopStore(structuredClone(workshop));
  const saved = reload.get(id)!;
  expect(saved.report).toMatchObject({ confirmed: true, archived: false, userEdited: false });
  expect(reportSubtasks(saved.report, false, false).every(s => s.done)).toBe(true);
  expect(reportButtons(saved.report, false, false)).toContain('归档报告');
  expect(buildIllustratedReportPdfHtml(saved as unknown as Workshop)).toContain('7/7');
  reload.updateReport(id, reportChange(saved.report, markdown, 'archive')!);
  expect(new CloudAidtWorkshopStore(structuredClone(saved)).get(id)?.report)
    .toMatchObject({ confirmed: true, archived: true, markdown, userEdited: false });
  expect(reload.generateReport(id)?.report).toMatchObject({ confirmed: false, archived: false });
});

test('old combined confirmations retain archive status on an unchanged preview but edits require fresh confirmation', () => {
  const workshop = createStarterWorkshop();
  const { report, id } = workshop;
  report.markdown = '# 旧报告';
  report.confirmed = true;
  delete report.archived;
  expect(reportState(report)).toEqual({ generated: true, confirmed: true, archived: true });
  expect(reportButtons(report, false, false)).toContain('已归档');
  expect(reportChange(report, report.markdown, 'save')).toBeNull();
  expect(reportSubtasks(report, true, true).at(-1)?.done).toBe(false);
  expect(() => reportChange(report, '  ', 'confirm')).toThrow();
  expect(() => reportChange(report, '# 修改', 'archive')).toThrow();
  const store = new CloudAidtWorkshopStore(workshop);
  store.updateReport(id, { markdown: '# 修改' });
  expect(report).toMatchObject({ confirmed: false, archived: false, userEdited: true });
  store.updateReport(id, { archived: true });
  expect(report.archived).toBe(false);
  store.updateReport(id, { confirmed: true });
  expect(report).toMatchObject({ confirmed: true, archived: false });
});

test('only changed testing evidence reopens a report, even when the team visited step 07 first', () => {
  const workshop = createStarterWorkshop();
  const { id, report } = workshop;
  const store = new CloudAidtWorkshopStore(workshop);
  const save = (input: Record<string, unknown>) => store.applyStepAction(id, 5, input);
  const grid = { action: 'save_feedback_grid', testGoal: '能否找到车次', negative: '找不到入口', improvements: '突出入口' };
  save(grid);
  store.generateReport(id);
  const original = report.markdown;
  expect(original?.split('\n').filter(line => line.includes('找不到入口')))
    .toEqual(['- 操作卡点 · 找不到入口']);
  report.confirmed = true;
  delete report.archived;
  expect(workshop.steps[5].confirmed).toBe(false);
  save({ ...grid, negative: ' 找不到入口 ' });
  save({ action: 'sync_artifacts', artifacts: [{ index: 9, html: '<article>更新卡片</article>' }] });
  expect(reportState(report)).toMatchObject({ confirmed: true, archived: true });
  for (const mutation of [
    () => save({ action: 'save_fields', fields: { 测试计时: '01:50 · 已完成' } }),
    () => save({ action: 'save_fields', fields: { 迭代分工: 'P0 | 优化 | 李 | 周五' } }),
    () => save({ action: 'update_field', key: '测试目标', value: '新的目标' }),
    () => save({ ...grid, testGoal: '新的目标', negative: '缺少时刻表' }),
    () => store.addStepMessage(id, 5, '本轮改进：增加时刻表'),
    () => save({ action: 'upload_board_photo', dataUrl: 'data:image/png;base64,AAAA' }),
  ]) {
    mutation();
    const restored = new CloudAidtWorkshopStore(structuredClone(workshop)).get(id)!.report;
    expect(restored).toMatchObject({ markdown: original, confirmed: false, archived: false, needsReview: true });
    expect(reportStatus(restored, false)).toContain('测试资料已变化');
    store.updateReport(id, { confirmed: true, archived: true });
    expect(report.needsReview).toBe(false);
  }
  save(grid);
  store.updateReport(id, { markdown: '# 核实过的正文' });
  expect(report.needsReview).toBe(false);
  save({ ...grid, improvements: '标明时刻表' });
  expect(report.needsReview).toBe(true);
  store.generateReport(id);
  expect(report.needsReview).toBe(false);
});

test('an explicit card edit updates the preview and reopens the report, but saving identical HTML does not', () => {
  const workshop = createStarterWorkshop();
  const { id, report, steps, artifacts } = workshop;
  const store = new CloudAidtWorkshopStore(workshop);
  steps[5].confirmed = true;
  artifacts.saved[9] = artifacts.drafts[9] = '<article>原卡</article>';
  Object.assign(report, { markdown: '# 原文', confirmed: true, archived: true });
  store.saveArtifact(id, 9, artifacts.saved[9]);
  expect(report.archived).toBe(true);
  expect(steps[5].confirmed).toBe(true);
  store.saveArtifact(id, 9, '<article>改进项有变化</article>');
  expect(steps[5].confirmed).toBe(false);
  expect(artifacts.drafts[9]).toEqual(artifacts.saved[9]);
  expect(report).toMatchObject({ markdown: '# 原文', confirmed: false, archived: false, needsReview: true });
});

test('the PDF template contains the real narrative, interview pictures and distinct portraits', () => {
  const ws = createStarterWorkshop() as unknown as Workshop;
  const dataUrl = 'data:image/png;base64,AAAA';
  ws.steps[2].personaPhoto = dataUrl;
  ws.steps[2].personaCandidates = [
    { id: 'one', name: '小何', photoDataUrl: dataUrl },
    { id: 'two', name: '小黄', photoDataUrl: 'data:image/png;base64,BBBB' },
  ] as typeof ws.steps[2]['personaCandidates'];
  ws.steps[1].discoveryPhoto = 'data:image/png;base64,CCCC';
  ws.report.markdown = '## 项目发现\n\n访谈时记录的中文原话';
  const html = buildIllustratedReportPdfHtml(ws);
  expect(html).toContain('访谈时记录的中文原话');
  expect(html.match(/data:image\/png;base64,AAAA/g)).toHaveLength(1);
  expect(html).toContain('data:image/png;base64,BBBB');
  expect(html).toContain('data:image/png;base64,CCCC');
});

test('pagination respects chapter starts, moves a heading with its card and splits oversized paragraphs only between lines', () => {
  expect(reportPages(325, 100, [75], [
    { top: 135, bottom: 175 }, { top: 155, bottom: 208 },
    { top: 213, bottom: 322 }, { top: 230, bottom: 245 },
  ])).toEqual([
    { top: 0, bottom: 75 }, { top: 75, bottom: 135 },
    { top: 135, bottom: 230 }, { top: 230, bottom: 325 },
  ]);
});

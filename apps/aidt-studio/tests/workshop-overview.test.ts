// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import type { Workshop } from '../web/types';
import { renderWorkshopOverview } from '../web/workshopOverview';

const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
const text = (selector: string) => document.querySelector(selector)?.textContent;
function blank() {
  return {
    id: 'group', title: 'Library <em>visits</em>', teamName: 'A', members: '',
    engine: { lang: 'zh', model: 'test', port: 11434 },
    steps: Array.from({ length: 6 }, () => ({ fields: {}, notes: [], ideas: { phase: 'start' } })),
    artifacts: { saved: [], drafts: [] }, report: {},
  } as unknown as Workshop;
}

function draw(ws: Workshop) {
  const go = vi.fn();
  renderWorkshopOverview(document.querySelector('main')!, ws, {
    go, unlocked: () => true, title: String, reportDirty: false, delivery: '',
  });
  return go;
}

afterEach(() => {
  setLang('zh');
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('six outputs, independent report entry and an action reflecting real work', () => {
  setLang('zh');
  document.body.innerHTML = '<main></main>';
  const ws = blank();
  Object.assign(ws.steps[0], { notes: [{ guideOnly: true }] });
  const go = draw(ws);
  expect(document.querySelectorAll('.journey-step')).toHaveLength(6);
  expect(text('.journey-progress')).toContain('0 / 6');
  expect(document.querySelector('.journey h1 em')).toBeNull();
  expect(text('#ov-next-go')).toContain('开始第 01 步');
  expect(text('.journey-focus')).toContain('谁');
  expect(text('.journey-step[data-step="1"]')).toContain('用户发现卡');
  button('#ov-next-go').click();
  button('.journey-step[data-step="5"]').click();
  button('.journey-report').click();
  expect(go.mock.calls).toEqual([[0], [5], [7]]);
  ws.steps[0].fields['目标用户'] = '学生';
  draw(ws);
  expect(text('#ov-next-go')).toContain('继续第 01 步');
  expect(text('.journey-focus')).toContain('做什么');
  Object.assign(ws.steps[0], { confirmed: true, chosen: '找不到座位' });
  Object.assign(ws.steps[1], { needsReview: true });
  draw(ws);
  expect(text('.journey-progress')).toContain('1 / 6');
  expect(text('.journey-focus blockquote')).toContain('找不到座位');
  expect(text('.journey-step[aria-current="step"]')).toContain('待复核');
  expect(text('#ov-next-go')).toContain('复核');
});

test('the report becomes the primary action after all six activities', () => {
  setLang('en');
  document.body.innerHTML = '<main></main>';
  const ws = blank();
  ws.steps.forEach(step => { step.confirmed = true; });
  const go = draw(ws);
  expect(text('.journey-progress')).toContain('6 / 6');
  expect(text('#ov-next-go')).toContain('Create project report');
  expect(document.querySelector('.journey-report')).toBeNull();
  button('#ov-next-go').click();
  expect(go).toHaveBeenCalledWith(7);
  Object.assign(ws.report, { markdown: 'Report', confirmed: true });
  draw(ws);
  expect(text('#ov-next-go')).toContain('View confirmed report');
});

test('a blank Define step leads back to evidence before offering persona generation', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#overview');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const ws = blank();
  Object.assign(ws.steps[2], { notes: [{ guideOnly: true, value: '什么是画像？', reply: '用于理解用户' }] });
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', async () => Response.json({ ok: true, models: [], workshops: [], active: ws, workshop: ws }));
  await import('../web/main');
  await vi.waitFor(() => expect(button('.journey-step[data-step="2"]')).toBeTruthy());
  button('.journey-step[data-step="2"]').click();
  await vi.waitFor(() => expect(button('[data-discovery-progress]')).toBeTruthy());
  expect(text('.stage-question')).toContain('原话和观察');
  expect(text('[data-guide-only]')).toContain('仅对话');
  expect(document.querySelector('.stage-methods[open]')).toBeNull();
  expect(document.querySelectorAll('.stage-outputs li')).toHaveLength(2);
  expect(text('#guide-slot')).not.toContain('生成 3 个');
  button('[data-discovery-progress]').click();
  await vi.waitFor(() => expect(location.hash).toEqual('#step-2'));
  expect(text('.stage-question')).toContain('谁亲身经历');
}, 20_000);

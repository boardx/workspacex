// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanGroupArtifact } from '../../web/lib/aidt/group-artifact';
import { setLang } from '../web/i18n';
import { syncRevisionCards } from '../web/stepRevision';
import { materializeCard, previewCardIndexes } from '../web/templates';
import type { Workshop } from '../web/types';

beforeEach(() => setLang('zh'));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

function workshop() {
  const ws = {
    id: 'a', title: '示例', engine: { lang: 'zh', model: 'local', port: 11434 },
    steps: Array.from({ length: 6 }, (_, i) => ({
      confirmed: i < 4, fields: {}, notes: [{ value: '原始材料', reply: '已收到' }], ideas: { phase: 'start' },
    })),
    artifacts: { saved: [], drafts: [] }, report: {},
  } as unknown as Workshop;
  ws.steps[4].fields['原型用途'] = '生成界面';
  ws.steps[4].prototypeScenario = 'ui';
  ws.steps[4].customPrototypeImage = 'data:image/png;base64,YQ==';
  ws.steps[5].fields['测试目标'] = '查看教材';
  for (const [index, card] of [[4, 6], [5, 7]]) {
    ws.artifacts.saved[card] = ws.artifacts.drafts[card] = materializeCard(ws, index, card);
  }
  return ws;
}

test.each([[4, 6, '原型用途'], [5, 7, '测试目标']] as const)('only refreshes an unchanged generated card %s', async (index, card, field) => {
  const before = workshop();
  const after = structuredClone(before);
  after.steps[index].fields[field] = '查看课表';
  const sync = vi.fn(async (ws: Workshop) => ws);
  await syncRevisionCards(before, after, index, sync);
  expect(sync).toHaveBeenCalledWith(after, index, [card]);
  sync.mockClear();
  for (const cache of ['drafts', 'saved'] as const) {
    const manual = structuredClone(after);
    manual.artifacts[cache][card] += '<p>手改</p>';
    expect(await syncRevisionCards(before, manual, index, sync)).toBe(manual);
  }
  after.steps[index].notes.at(-1)!.guideOnly = true;
  await syncRevisionCards(before, after, index, sync);
  after.steps[index].notes.at(-1)!.guideOnly = false;
  after.steps[index].confirmed = true;
  await syncRevisionCards(before, after, index, sync);
  expect(sync).not.toHaveBeenCalled();
});

test.each([
  [1, 2, '当时情境'], [2, 3, '核心需求'], [4, 6, '原型用途'], [5, 7, '测试目标'], [5, 8, '现场反馈'], [5, 9, '本轮改进'],
] as const)('step %s refreshes card %s returned by group storage but protects a participant edit', async (index, card, field) => {
  const before = workshop();
  const step = before.steps[index];
  step.confirmed = false;
  if (index === 1) step.fields = { 访谈对象: '小周', 一句原话: '没找到' };
  if (card === 8) step.feedbackGrid = { positive: '', negative: '上课前', newIdea: '', question: '' };
  if (card === 9) step.feedbackGrid = { positive: '快', negative: '', newIdea: '', question: '' };
  step.fields[field] = '上课前';
  const raw = materializeCard(before, index, card);
  const stored = cleanGroupArtifact(raw);
  expect(stored).toContain('上课前');
  before.artifacts.saved[card] = before.artifacts.drafts[card] = stored;
  const after = structuredClone(before);
  after.steps[index].fields[field] = '上课后';
  if (card === 8) after.steps[index].feedbackGrid!.negative = '上课后';
  const sync = vi.fn(async (ws: Workshop) => {
    ws.artifacts.saved[card] = cleanGroupArtifact(materializeCard(ws, index, card));
    return ws;
  });
  const synced = await syncRevisionCards(before, after, index, sync, true);
  expect(sync).toHaveBeenCalledWith(expect.anything(), index, [card]);
  expect(synced.artifacts.saved[card]).toContain('上课后');
  for (const modified of [
    stored.replace('上课前', '手改过'),
    stored.replace('contenteditable="true"', 'contenteditable="false"'),
    stored.replace('<article ', '<article style="color:red" '),
    stored.replace('上课前', '<b>上课前</b>'),
  ]) {
    expect(modified).not.toBe(stored);
    after.artifacts.saved[card] = cleanGroupArtifact(modified);
    await syncRevisionCards(before, after, index, sync, true);
  }
  if (card === 6) {
    after.artifacts.saved[card] = stored.replace('base64,YQ==', 'base64,Yg==');
    expect(after.artifacts.saved[card]).not.toBe(stored);
    await syncRevisionCards(before, after, index, sync, true);
  }
  expect(sync).toHaveBeenCalledOnce();
});

test('creates a grid only after the participant classifies an observation in chat', async () => {
  const before = workshop();
  const pending = structuredClone(before);
  pending.steps[5].fields['现场反馈'] = '按钮难找';
  pending.steps[5].feedbackGrid = { positive: '', negative: '', newIdea: '', question: '' };
  const sync = vi.fn(async (ws: Workshop) => ws);
  await syncRevisionCards(before, pending, 5, sync);
  expect(sync).not.toHaveBeenCalled();
  const classified = structuredClone(pending);
  classified.steps[5].feedbackGrid!.negative = '按钮难找';
  await syncRevisionCards(pending, classified, 5, sync);
  expect(sync).toHaveBeenCalledWith(classified, 5, [8]);
});

test('a failed revision sync leaves the chat receipt and cached outputs untouched', async () => {
  const before = workshop();
  const after = structuredClone(before);
  after.steps[5].fields['测试目标'] = '查看课表';
  const sync = async (ws: Workshop) => {
    ws.artifacts.saved[7] = 'failed';
    throw new Error('offline');
  };
  await expect(syncRevisionCards(before, after, 5, sync)).rejects.toThrow('offline');
  expect(before.artifacts).toEqual(after.artifacts);
  expect(after.steps[5].fields['测试目标']).toBe('查看课表');
});

test('redrafting hides the previous final question but retains its original saved card', () => {
  const ws = workshop();
  const step = ws.steps[2];
  step.confirmed = false;
  step.personaConfirmed = true;
  step.hmwOriginal = '新的问题？';
  ws.artifacts.saved[4] = '<article>已保存的问题</article>';
  expect(previewCardIndexes(ws, 2, true)).not.toContain(4);
  expect(ws.artifacts.saved[4]).toContain('已保存的问题');
  step.hmwChoice = step.hmwOriginal;
  expect(previewCardIndexes(ws, 2, true)).toContain(4);
});

test('a completed interview can create and revise a discovery card without overwriting a manual page', async () => {
  const before = workshop();
  const interview = before.steps[1];
  interview.confirmed = false;
  interview.ready = true;
  interview.fields = { 访谈对象: '小周', 一句原话: '没找到' };
  const after = structuredClone(before);
  after.steps[1].fields['当时情境'] = '下课';
  const sync = vi.fn(async (ws: Workshop) => {
    ws.artifacts.saved[2] = materializeCard(ws, 1, 2);
    return ws;
  });
  await syncRevisionCards(before, after, 1, sync);
  expect(sync).not.toHaveBeenCalled();
  const first = await syncRevisionCards(before, after, 1, sync, true);
  expect(first.artifacts.saved[2]).toContain('下课');
  const next = structuredClone(first);
  next.steps[1].fields['当时情境'] = '上课';
  const revised = await syncRevisionCards(first, next, 1, sync, true);
  expect(revised.artifacts.saved[2]).toContain('上课');
  next.artifacts.saved[2] = first.artifacts.saved[2]!.replace('下课', '手动补充的观察');
  const manual = await syncRevisionCards(first, next, 1, sync, true);
  expect(manual.artifacts.saved[2]).toContain('手动补充的观察');
  expect(sync).toHaveBeenCalledTimes(2);
});

test('the first chat improvement creates the iteration card without overwriting an edited one', async () => {
  const before = workshop();
  before.steps[5].feedbackGrid = { positive: '快', negative: '', newIdea: '', question: '' };
  const after = structuredClone(before);
  after.steps[5].fields['本轮改进'] = '增加练习';
  const sync = vi.fn(async (ws: Workshop) => {
    ws.artifacts.saved[9] = materializeCard(ws, 5, 9);
    return ws;
  });
  const synced = await syncRevisionCards(before, after, 5, sync);
  expect(synced.artifacts.saved[9]).toContain('增加练习');
  after.artifacts.saved[9] = materializeCard(before, 5, 9) + '<p>手改</p>';
  await syncRevisionCards(before, after, 5, sync);
  expect(sync).toHaveBeenCalledOnce();
});

test('editing a purpose goes through chat, refreshes an equal-length preview and keeps questions out of the drawing engine', async () => {
  history.replaceState(null, '', '/_aidt/index.html#step-5');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const ws = workshop();
  const step = ws.steps[4];
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      if (url.endsWith('/steps/4/message')) {
        const guideOnly = body.message.endsWith('？');
        if (!guideOnly) step.fields['原型用途'] = body.message.slice('原型用途：'.length);
        step.notes.push({ value: body.message, reply: guideOnly ? '可以帮你解释。' : '已调整。', guideOnly });
        sent.push(body.message);
      } else if (url.endsWith('/steps/4/action') && body.action === 'sync_artifacts') {
        ws.artifacts.saved[6] = ws.artifacts.drafts[6] = body.artifacts[0].html;
        sent.push(body.action);
      } else if (/image|generate|drawing|forma/.test(url)) sent.push(url);
    }
    return Response.json({ ok: true, models: [], templates: [], workshops: [], active: ws, workshop: ws, flux2Ready: true });
  });
  const frame = () => document.querySelector<HTMLIFrameElement>('[data-artifact="6"] iframe');
  const input = () => document.querySelector<HTMLTextAreaElement>('#chat-input')!;
  const send = () => document.querySelector<HTMLButtonElement>('#btn-send')!.click();
  const edit = () => document.querySelector<HTMLButtonElement>('#notes-slot button');
  await import('../web/main');
  await vi.waitFor(() => expect(frame()?.srcdoc).toContain('生成界面'));
  expect(edit()?.textContent).toBe('修改原型用途');
  edit()!.click();
  expect(input().value).toBe('原型用途：生成界面');
  input().value = '原型用途：修改界面';
  send();
  await vi.waitFor(() => expect(frame()?.srcdoc).toContain('修改界面'));
  expect(frame()?.srcdoc).not.toContain('生成界面');
  input().value = '怎么生成界面？';
  send();
  await vi.waitFor(() => expect(document.querySelector('#notes-slot [data-guide-only]')).toBeTruthy());
  edit()!.click();
  expect(input().value).toBe('原型用途：修改界面');
  expect(sent).toEqual(['原型用途：修改界面', 'sync_artifacts', '怎么生成界面？']);
}, 30_000);

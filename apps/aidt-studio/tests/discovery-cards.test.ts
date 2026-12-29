// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { CloudAidtWorkshopStore, createStarterWorkshop } from '../../web/lib/aidt/cloud-aidt-store';
import { setLang } from '../web/i18n';
import { materializeCard, previewCardIndexes } from '../web/templates';
import type { Workshop } from '../web/types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

test('a name, transcript, photo or partial notes cannot produce a discovery card', () => {
  const ws = createStarterWorkshop() as unknown as Workshop;
  const step = ws.steps[1];
  step.ready = true;
  step.fields = { 访谈对象: '小林' };
  expect(materializeCard(ws, 1, 2)).toBe('');
  step.fields = { 访谈对象: '旧记录', 一句原话: '上周忘了', 当时情境: '下班时' };
  expect(materializeCard(ws, 1, 2)).toContain('下班时');
  // Top-level fields can still mirror the previous participant.
  const pending = {
    id: 'b', index: 1, interviewee: '小林', transcript: '正在录入', quoteOptions: [],
    selectedQuote: '  ', context: '排队', photoDataUrl: 'data:image/png;base64,BBBB',
  };
  step.interviews = [pending];
  expect(materializeCard(ws, 1, 2)).toBe('');
  Object.assign(pending, { selectedQuote: '没赶上', context: ' ', behavior: ' ' });
  expect(materializeCard(ws, 1, 2)).toBe('');
  step.activeInterviewId = pending.id;
  step.interviews.push(
    { ...pending, id: 'a', interviewee: '小陈', photoDataUrl: '', selectedQuote: '找不到', context: '等车时' },
    { ...pending, id: 'c', interviewee: '小王', photoDataUrl: '', selectedQuote: '赶时间', behavior: '看表' }
  );
  const html = materializeCard(ws, 1, 2);
  expect(html.match(/<article\b/g)).toHaveLength(2);
  expect(html).toMatch(/小陈[\s\S]*找不到[\s\S]*等车时[\s\S]*小王[\s\S]*赶时间[\s\S]*看表/);
  expect(html).not.toMatch(/小林|没赶上|BBBB|旧记录|下班时/);
});

test('review drops legacy placeholder pages but preserves edited cards when the participants match', () => {
  const ws = createStarterWorkshop() as unknown as Workshop;
  const step = ws.steps[1];
  step.confirmed = true;
  const { drafts, saved } = ws.artifacts;
  saved[1] = '<article>提纲</article>';
  drafts[2] = saved[2] = '<article>旧占位卡</article>';
  expect(previewCardIndexes(ws, 1, true)).toEqual([1]);
  const participant = {
    id: 'a', index: 1, interviewee: '小陈', transcript: '', quoteOptions: [],
    selectedQuote: '我想试试', context: '现场排队',
  };
  step.interviews = [participant, { ...participant, id: 'b', index: 2, interviewee: '小林', selectedQuote: '' }];
  saved[2] = '<article>小陈手动修改</article><article>小林</article>';
  drafts[2] = '<article>小陈草稿</article><article>小林</article>';
  expect(previewCardIndexes(ws, 1, true)).toEqual([1, 2]);
  expect(saved[2]).toContain('小陈手动修改');
  expect(drafts[2]).toContain('小陈草稿');
  expect(saved[2]).not.toContain('小林');
  expect(drafts[2]).not.toContain('小林');
  drafts[2] = saved[2] = '<article>小陈手动修改</article>';
  expect(previewCardIndexes(ws, 1, true)).toEqual([1, 2]);
  expect(saved[2]).toBe('<article>小陈手动修改</article>');
  drafts[2] = saved[2] = '<article class="quote"><div role="textbox"></div></article>';
  expect(previewCardIndexes(ws, 1, true)).toEqual([1, 2]);
  expect(saved[2]).toContain('现场排队');
});

test('step 02 hides stale discovery HTML until saved and keeps only completed participants', async () => {
  setLang('zh');
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  location.hash = 'step-2';
  const store = new CloudAidtWorkshopStore();
  const { active } = store.list();
  store.applyStepAction(active.id, 1, { action: 'confirm_guide' });
  active.artifacts.saved[1] = '<article>提纲</article>';
  active.artifacts.saved[2] = '<article>旧占位卡</article>';
  const synced: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/action')) {
      const body = JSON.parse(String(init?.body));
      if (body.action === 'sync_artifacts') {
        for (const card of body.artifacts) if (card.index === 2) synced.push(card.html);
      }
      store.applyStepAction(active.id, 1, body);
    }
    return Response.json({ ok: true, models: [], ...store.list(), workshop: active });
  });
  await import('../web/main');
  const name = () => document.querySelector<HTMLInputElement>('#s2-participant-name')!;
  const card = () => document.querySelector('[data-artifact="2"]');
  const button = (text: string) => Array.from(document.querySelectorAll('button'))
    .find(b => b.textContent?.includes(text))!;
  await vi.waitFor(() => expect(name()).toBeTruthy());
  expect(document.querySelector('[data-artifact="1"]')).toBeTruthy();
  expect(card()).toBeNull();
  name().value = '小陈';
  button('保存称呼').click();
  await vi.waitFor(() => {
    expect(active.steps[1].interviews[0].interviewee).toBe('小陈');
    expect(button('👤 小陈').disabled).toBe(false);
  });
  expect(synced).toEqual([]);
  expect(card()).toBeNull();
  document.querySelector<HTMLButtonElement>('#btn-s2-unlock-discovery')!.click();
  expect(document.activeElement?.id).toBe('s2-quote-input');
  expect(document.querySelector('.field-pill.is-pin-target')?.textContent).toContain('制作 2-2 用户发现卡');
  expect(document.querySelector('#btn-s2-magic-quote')?.textContent).toBe('查看选句方法');
  expect(document.body.textContent).toContain('上传引言录音');
  expect(document.body.textContent).toContain('上传观察录音');
  document.querySelector<HTMLTextAreaElement>('#s2-quote-input')!.value = '我找不到入口';
  document.querySelector<HTMLTextAreaElement>('#s2-obs-input')!.value = '来回走了三趟';
  const save = document.querySelector<HTMLButtonElement>('#btn-s2-save-discovery')!;
  expect(save.disabled).toBe(false);
  save.click();
  await vi.waitFor(() => {
    expect(synced).toHaveLength(1);
    expect(card()).toBeTruthy();
  }, { timeout: 5000 });
  expect(synced[0]).toContain('我找不到入口');
  button('添加下一位').click();
  await vi.waitFor(() => expect(name().value).not.toBe('小陈'));
  expect(card()).toBeTruthy();
  expect(synced).toHaveLength(1);
  button('👤 小陈').click();
  await vi.waitFor(() => expect(name().value).toBe('小陈'));
  button('删除本受访者').click();
  expect(document.querySelector('.modal-dialog')?.textContent).toContain('小陈');
  document.querySelector<HTMLButtonElement>('.modal-dialog [data-cancel]')!.click();
  await Promise.resolve();
  expect(active.steps[1].interviews).toHaveLength(2);
  expect(card()).toBeTruthy();
  button('删除本受访者').click();
  document.querySelector<HTMLButtonElement>('.modal-dialog [data-ok]')!.click();
  await vi.waitFor(() => expect(card()).toBeNull());
  expect(document.querySelector('[data-artifact="1"]')).toBeTruthy();
  expect(synced).toHaveLength(1);
}, 40_000);

test('discovery cards never substitute a sample photo for interview evidence', () => {
  setLang('zh');
  const { active } = new CloudAidtWorkshopStore().list();
  const ws = active as unknown as Workshop;
  Object.assign(ws.steps[1], {interviews:[
    {id:'p1',selectedQuote:'甲',behavior:'停步',photoDataUrl:'data:image/png;base64,QQ=='},
    {id:'p2',selectedQuote:'乙',behavior:'问路'},
  ]});
  const doc = new DOMParser().parseFromString(materializeCard(ws, 1, 2), 'text/html');
  expect(doc.querySelector('[data-interview-id=p1] .photo img')?.getAttribute('src')).toContain('QQ==');
  const second = doc.querySelector('[data-interview-id=p2]')!;
  expect(second.querySelector('.photo img')).toBeNull();
  expect(second.textContent).toContain('未上传现场照片');
  expect(second.textContent).toContain('用户发现卡 #2');
});

test.each([['赶车的乘客', '受访者 01'], ['小王', '小王']])('a participant is distinct from a target audience (%s)', (input, expected) => {
  const store = new CloudAidtWorkshopStore();
  const { workshop } = store.create({ title: '访谈对象' });
  workshop.steps[0]!.fields = { 目标用户: '赶车的乘客' };
  workshop.steps[1]!.fields = { 访谈对象: input };
  store.applyStepAction(workshop.id, 1, { action: 'confirm_guide' });
  expect(workshop.steps[1]!.interviews[0]?.interviewee).toBe(expected);
  expect(workshop.steps[1]!.fields['访谈对象']).toBe(input);
});

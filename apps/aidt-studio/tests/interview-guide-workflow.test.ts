// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { CloudAidtWorkshopStore } from '../../web/lib/aidt/cloud-aidt-store';
import { setLang } from '../web/i18n';
import { guideChangeWarning, interviewGuideStarter, reviewInterviewGuide } from '../web/interviewGuidePanel';
import { participantControls } from '../web/interviewGuideParticipants';
import type { Workshop } from '../web/types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
  setLang('zh');
});

function fixture() {
  setLang('zh');
  const store = new CloudAidtWorkshopStore();
  const { workshop } = store.create({ title: '访客排队调研' });
  workshop.steps[0]!.fields = { 目标用户: '游客', 具体场景: '大厅购票', 遇到的问题: '反复排队' };
  return { store, ws: workshop as unknown as Workshop };
}

test('2-1 inserts an editable scenario once and never overwrites the participant’s own message', () => {
  const { ws } = fixture();
  const box = interviewGuideStarter(ws, false);
  const input = document.createElement('textarea');
  input.id = 'chat-input';
  input.dataset.step = '1';
  document.body.append(box, input);
  const onInput = vi.fn();
  input.addEventListener('input', onInput);
  expect(box.textContent).toContain('2-1');
  box.querySelector('button')!.click();
  expect(input.value).toMatch(/访谈对象.*游客\n想了解什么.*大厅购票.*反复排队/);
  input.value = '我有另外的目标';
  box.querySelector('button')!.click();
  expect(input.value).toBe('我有另外的目标');
  expect(onInput).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(input);
});

test('the guide exports questions alone, and selects them for manual copying if clipboard access fails', async () => {
  const { ws } = fixture();
  ws.steps[1].guideDraft = { 主要问题: '上次怎么排队？', 扩展问题: '当时看到了什么？' };
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
  const box = reviewInterviewGuide(ws, false, vi.fn(), vi.fn());
  document.body.append(box);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  expect(box.textContent).toContain('2-1 · 核对');
  const copy = box.querySelector<HTMLButtonElement>('#btn-s2-copy-guide')!;
  copy.click();
  await vi.waitFor(() => expect(box.textContent).toContain('已复制'));
  expect(writeText.mock.calls[0][0]).toMatch(/主要问题.*怎么排队.*扩展问题.*看到了什么/s);
  expect(writeText.mock.calls[0][0]).not.toContain('确认');
  copy.click();
  await vi.waitFor(() => expect(box.textContent).toContain('请手动复制'));
  expect(window.getSelection()?.toString()).toContain('上次怎么排队');
});

test('namesake tabs identify the current person, ignore IME confirmation and protect another person’s draft', () => {
  const { store, ws } = fixture();
  store.applyStepAction(ws.id, 1, { action: 'confirm_guide' });
  store.applyStepAction(ws.id, 1, { action: 'add_interview' });
  const list = ws.steps[1].interviews!;
  list[0].interviewee = list[1].interviewee = '晓程';
  const rename = vi.fn();
  const input = participantControls(document.body, list, list[1], {
    busy: false, canDelete: () => true, select: vi.fn(), remove: vi.fn(), rename,
  });
  expect(document.querySelector('[aria-pressed=true]')!.textContent).toContain('晓程 · #2');
  expect(document.querySelector('[aria-pressed=false]')!.textContent).toContain('晓程 · #1');
  expect(input.labels?.length).toBe(1);
  input.value = '小程';
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
  expect(rename).not.toHaveBeenCalled();
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  expect(rename).toHaveBeenCalledWith('小程');
  expect(guideChangeWarning(ws, false, new Map(), { [`s2-quote-${list[0].id}`]: '这句还没保存' })).toContain('第 1 位');
});

test('deletion rechecks recorder state both before opening and after accepting the dialog', async () => {
  const { store, ws } = fixture();
  store.applyStepAction(ws.id, 1, { action: 'confirm_guide' });
  store.applyStepAction(ws.id, 1, { action: 'add_interview' });
  const list = ws.steps[1].interviews!;
  let phase = 'idle';
  const remove = vi.fn();
  participantControls(document.body, list, list[1], {
    busy: false, canDelete: () => phase === 'idle', select: vi.fn(), remove, rename: vi.fn(),
  });
  const button = document.querySelector<HTMLButtonElement>('#btn-s2-delete-participant')!;
  phase = 'recording';
  button.click();
  expect(document.querySelector('.modal-dialog')).toBeNull();
  phase = 'idle';
  button.click();
  phase = 'draining';
  document.querySelector<HTMLButtonElement>('.modal-dialog [data-ok]')!.click();
  await Promise.resolve();
  expect(remove).not.toHaveBeenCalled();
  phase = 'idle';
  button.click();
  document.querySelector<HTMLButtonElement>('.modal-dialog [data-ok]')!.click();
  await Promise.resolve();
  expect(remove).toHaveBeenCalledTimes(1);
});

test('a failed transcript can be retried, quoted and saved, and edits must be resolved before confirming', async () => {
  const { store, ws } = fixture();
  store.applyStepAction(ws.id, 1, { action: 'confirm_guide' });
  const step = ws.steps[1];
  history.replaceState(null, '', '/_aidt/index.html#step-2');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const writes: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/action')) {
      const body = JSON.parse(String(init?.body));
      if (body.action === 'save_interview_transcript') {
        writes.push(body.transcript);
        if (writes.length === 1) return Response.json({ error: 'offline' }, { status: 503 });
      }
      store.applyStepAction(ws.id, 1, body);
    }
    return Response.json({ ok: true, models: [], ...store.list(), workshop: ws });
  });
  const field = (id: string) => document.querySelector<HTMLTextAreaElement>('#' + id)!;
  const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!;
  const type = (id: string, text: string) => {
    field(id).value = text;
    field(id).dispatchEvent(new Event('input'));
  };
  await import('../web/main');
  const transcript = () => field('interview-transcript');
  await vi.waitFor(() => expect(transcript()).toBeTruthy());
  const original = '我等了半小时才买到票。';
  transcript().focus();
  type('interview-transcript', original);
  await vi.waitFor(() => expect(button('btn-s2-retry-save').hidden).toBe(false), { timeout: 3000 });
  expect(transcript().value).toBe(original);
  button('btn-s2-retry-save').click();
  await vi.waitFor(() => expect(step.interviews![0].transcript).toBe(original));
  expect(writes).toEqual([original, original]);
  transcript().setSelectionRange(0, 6);
  button('btn-s2-excerpt').click();
  expect(field('s2-quote-input').value).toBe('我等了半小时');
  expect(button('btn-s2-photo').getAttribute('aria-label')).toBe('上传现场照片');
  type('s2-obs-input', '游客两次走向服务台');
  button('btn-s2-save-discovery').click();
  await vi.waitFor(() => {
    expect(step.interviews![0].selectedQuote).toBe('我等了半小时');
    expect(button('btn-confirm-step')?.disabled).toBe(false);
  });
  type('s2-quote-input', '临时改动');
  button('btn-confirm-step').click();
  expect(step.confirmed).toBe(false);
  const choose = async (choice: 'ok' | 'cancel') => {
    document.querySelector<HTMLButtonElement>(`.modal-dialog [data-${choice}]`)!.click();
    await Promise.resolve();
  };
  transcript().setSelectionRange(6, 10);
  button('btn-s2-excerpt').click();
  await choose('cancel');
  expect(field('s2-quote-input').value).toBe('临时改动');
  button('btn-s2-excerpt').click();
  type('s2-quote-input', '有新的录音内容');
  await choose('ok');
  expect(field('s2-quote-input').value).toBe('有新的录音内容');
  button('btn-s2-excerpt').click();
  await choose('ok');
  expect(field('s2-quote-input').value).toBe('才买到票');
  button('btn-s2-discard-edits').click();
  await choose('cancel');
  expect(field('s2-quote-input').value).toBe('才买到票');
  button('btn-s2-discard-edits').click();
  type('s2-quote-input', '确认期间更新');
  await choose('ok');
  expect(field('s2-quote-input').value).toBe('确认期间更新');
  button('btn-s2-discard-edits').click();
  await choose('ok');
  expect(field('s2-quote-input').value).toBe('我等了半小时');
  button('btn-confirm-step').click();
  await vi.waitFor(() => expect(step.confirmed).toBe(true));
}, 30_000);

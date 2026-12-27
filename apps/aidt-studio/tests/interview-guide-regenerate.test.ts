// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { CloudAidtWorkshopStore } from '../../web/lib/aidt/cloud-aidt-store';
import { cleanGroupArtifact } from '../../web/lib/aidt/group-artifact';
import { setLang } from '../web/i18n';
import { materializeCard, numberQuestions } from '../web/templates';
import type { Workshop } from '../web/types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('chat and button reopen a legacy 2-1 for review without losing the participant or failed feedback', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#step-2');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const store = new CloudAidtWorkshopStore(undefined, cleanGroupArtifact);
  const { workshop } = store.create({ title: '创业团队访谈' });
  const { id } = workshop;
  const step = workshop.steps[1]!;
  workshop.steps[0]!.chosen = '创业者如何验证付费假设？';
  step.fields = { 访谈对象: '创业者' };
  step.guideDraft = { 主要问题: '上次是什么时候？', 扩展问题: '当时是什么情况？' };
  const legacy = materializeCard(workshop as unknown as Workshop, 1, 1).replace('generated-guide', '');
  store.saveArtifact(id, 1, legacy);
  store.applyStepAction(id, 1, { action: 'confirm_guide' });
  store.applyStepAction(id, 1, { action: 'add_interview' });
  const interviewId = step.activeInterviewId;
  store.applyStepAction(id, 1, { action: 'save_interview_transcript', interviewId, transcript: '上次报了价。' });
  const records = structuredClone(step.interviews);
  let failNext = false;
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (url.endsWith('/voice/stt')) return Response.json({ text: '上传的原话' });
    const body = JSON.parse(String(options?.body ?? '{}'));
    if (url.endsWith('/steps/1/message')) {
      calls.push(body.message);
      store.addStepMessage(id, 1, body.message);
    } else if (url.endsWith('/steps/1/action')) {
      calls.push(body.action);
      if (body.action === 'regenerate_interview_guide' && failNext) {
        failNext = false;
        return Response.json({ error: '暂时无法生成，请重试' }, { status: 502 });
      }
      store.applyStepAction(id, 1, body);
    }
    return Response.json({ ok: true, mode: 'cloud-web', models: [], workshops: [], active: workshop, workshop });
  });

  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
  const type = (selector: string, text: string) => {
    const field = document.querySelector<HTMLTextAreaElement>(selector)!;
    field.value = text;
    field.dispatchEvent(new Event('input'));
  };
  const right = () => document.querySelector<HTMLIFrameElement>('[data-artifact="1"] iframe')!.srcdoc;
  const review = () => button('[data-confirm-guide]');
  const regenerate = () => button('[data-regenerate-guide]');
  await import('../web/main');
  await vi.waitFor(() => expect(button('#btn-send')).toBeTruthy());
  const message = '帮我重新生成一份新的访谈问题。';
  type('#chat-input', message);
  // FileReader has not finished when the guide controls are clicked.
  const file = new File(['audio'], 'quote.wav', { type: 'audio/wav' });
  const picker = document.querySelector<HTMLInputElement>('button[aria-label$="· 用户引言"] + input[type=file]')!;
  Object.defineProperty(picker, 'files', { value: [file] });
  picker.dispatchEvent(new Event('change'));
  regenerate().click();
  button('#btn-send').click();
  expect(calls).not.toContain('regenerate_interview_guide');
  expect(calls).not.toContain(message);
  await vi.waitFor(() => expect(document.querySelector<HTMLTextAreaElement>('#s2-quote-input')?.value).toBe('上传的原话'));
  type('#s2-quote-input', '');
  button('#btn-send').click();
  await vi.waitFor(() => expect(review()?.disabled).toBe(false));
  expect(calls).toContain(message);
  expect(step.guideVersion).toBe(2);
  expect(right()).toContain(numberQuestions(step.guideDraft.主要问题));
  expect(right()).not.toContain('上次是什么时候');
  const first = step.guideDraft;
  review().click();
  await vi.waitFor(() => expect(regenerate()?.disabled).toBe(false));
  expect(workshop.artifacts.saved[1]).toContain(numberQuestions(first.主要问题));
  type('#s2-quote-input', '未保存的原话');
  regenerate().click();
  expect(calls).not.toContain('regenerate_interview_guide');
  type('#s2-quote-input', '');
  regenerate().click();
  expect(regenerate().textContent).toContain('正在生成访谈问题');
  expect(regenerate().disabled).toBe(true);
  await vi.waitFor(() => expect(review()?.disabled).toBe(false));
  expect(step.guideVersion).toBe(3);
  expect(step.guideDraft).not.toEqual(first);
  expect(right()).toContain(numberQuestions(step.guideDraft.主要问题));

  const feedback = '追问具体如何核实付款';
  failNext = true;
  type('.iter-textarea', feedback);
  button('.iter-actions button.primary').click();
  await vi.waitFor(() => expect(document.body.textContent).toContain('暂时无法生成'));
  expect(document.querySelector<HTMLTextAreaElement>('.iter-textarea')!.value).toBe(feedback);
  button('.iter-actions button.primary').click();
  await vi.waitFor(() => expect(right()).toContain('核实付款'));
  expect(document.querySelector<HTMLTextAreaElement>('.iter-textarea')!.value).toBe('');
  review().click();
  await vi.waitFor(() => expect(regenerate()?.disabled).toBe(false));
  expect(step.activeInterviewId).toBe(interviewId);
  expect(step.interviews).toEqual(records);
  expect(document.querySelector<HTMLTextAreaElement>('#interview-transcript')!.value).toBe('上次报了价。');
}, 20000);

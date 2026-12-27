// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { CloudAidtWorkshopStore } from '../../web/lib/aidt/cloud-aidt-store';
import { cleanGroupArtifact } from '../../web/lib/aidt/group-artifact';
import { setLang } from '../web/i18n';
import { editedGuideCard, materializeCard, previewInterviewGuide } from '../web/templates';
import type { Workshop } from '../web/types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

const payment = { 主要问题: '你上次报价后，对方接着做了什么？', 扩展问题: '谁参与了付款决定？' };
const teaching = { 主要问题: '上次备课时，你怎样核对材料？', 扩展问题: '哪些材料需要重写？' };

test('empty legacy question fields can refresh while a single manually written question is protected', () => {
  const { workshop } = new CloudAidtWorkshopStore().create({ title: '课堂观察' });
  const ws = workshop as unknown as Workshop;
  const empty = materializeCard(ws, 1, 1);
  ws.artifacts.saved[1] = empty;
  expect(editedGuideCard(ws)).toBeNull();
  const doc = new DOMParser().parseFromString(empty, 'text/html');
  doc.querySelector('[data-field="主要问题"]')!.textContent = '你教哪一门课？';
  ws.artifacts.saved[1] = doc.body.innerHTML;
  expect(editedGuideCard(ws)).toContain('你教哪一门课？');
});

test('2-1 follows the latest discussion draft and keeps edited and confirmed cards', () => {
  setLang('zh');
  const { workshop } = new CloudAidtWorkshopStore().create({ title: '课堂观察' });
  const ws = workshop as unknown as Workshop;
  const step = ws.steps[1];
  step.guideDraft = payment;
  Object.assign(step.fields, payment);
  const old = cleanGroupArtifact(materializeCard(ws, 1, 1));
  const legacy = old.replace('generated-guide', '');
  ws.artifacts.saved[1] = legacy;
  expect(editedGuideCard(ws)).toBeNull();
  ws.artifacts.saved[1] = ws.artifacts.drafts[1] = old;
  step.guideDraft = teaching;
  const preview = previewInterviewGuide(ws);
  expect(preview).toContain(teaching.主要问题);
  expect(preview).toContain(teaching.扩展问题);
  expect(preview).not.toContain(payment.主要问题);
  expect(ws.artifacts.saved[1]).toBe(old);
  step.ready = true;
  expect(previewInterviewGuide(ws)).toBe(old);
  step.ready = false;
  // Older cards saved by the inline editor have no generator marker.
  const manual = legacy.replace(payment.扩展问题, '你最后实际支付了多少钱？');
  ws.artifacts.saved[1] = manual;
  expect(editedGuideCard(ws)).toBe(manual);
  expect(previewInterviewGuide(ws)).toBe(manual);
});

test('2-1 updates on initial message and same-length revisions, without erasing edits on confirmation', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#step-2');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const store = new CloudAidtWorkshopStore(undefined, cleanGroupArtifact);
  const { workshop } = store.create({ title: '创业团队访谈' });
  const step = workshop.steps[1]!;
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (url.endsWith('/steps/1/message')) {
      const message = JSON.parse(String(options?.body)).message;
      ++step.guideVersion;
      step.guideDraft = { ...payment, 主要问题: message };
      if (step.guideVersion === 2) {
        // Simulate a persisted guide from before generated cards were marked.
        const legacy = materializeCard(workshop as unknown as Workshop, 1, 1).replace('generated-guide', '');
        store.saveArtifact(workshop.id, 1, legacy);
      }
    } else if (url.endsWith('/steps/1/action')) {
      const payload = JSON.parse(String(options?.body));
      calls.push(payload.action);
      store.applyStepAction(workshop.id, 1, payload);
    } else if (url.endsWith('/artifacts/1')) {
      store.saveArtifact(workshop.id, 1, JSON.parse(String(options?.body)).html);
    }
    return Response.json({ ok: true, mode: 'cloud-web', models: [], workshops: [], active: workshop, workshop });
  });
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
  const frame = () => document.querySelector<HTMLIFrameElement>('[data-artifact="1"] iframe')!;
  await import('../web/main');
  await vi.waitFor(() => expect(button('#btn-send')).toBeTruthy());
  for (const message of ['何时报价？', '何时付款？']) {
    const input = document.querySelector<HTMLTextAreaElement>('#chat-input')!;
    input.value = message;
    input.dispatchEvent(new Event('input'));
    button('#btn-send').click();
    await vi.waitFor(() => expect(frame()?.srcdoc).toContain(message));
    expect(document.querySelector('[data-confirm-guide]')?.parentElement?.textContent).toContain(message);
    if (step.guideVersion === 1) expect(workshop.artifacts.saved[1]).toBeFalsy();
  }
  const feedback = document.querySelector<HTMLTextAreaElement>('.iter-textarea')!;
  feedback.value = '追问具体如何核实付款';
  feedback.dispatchEvent(new Event('input'));
  button('.iter-actions button.primary').click();
  await vi.waitFor(() => expect(workshop.artifacts.saved[1]).toContain('核实付款'));
  expect(frame().srcdoc).toContain('核实付款');
  expect(calls).toContain('regenerate_interview_guide');
  button('[data-edit="1"]').click();
  const doc = frame().contentDocument!;
  doc.body.innerHTML = frame().srcdoc;
  frame().dispatchEvent(new Event('load'));
  const question = doc.querySelector('[data-field="扩展问题"]')!;
  question.textContent = '最终谁承担了费用？';
  question.dispatchEvent(new Event('input', { bubbles: true }));
  button('[data-confirm-guide]').click();
  expect(calls).not.toContain('confirm_guide');
  button('[data-save="1"]').click();
  await vi.waitFor(() => expect(frame().srcdoc).toContain('最终谁承担了费用？'));
  button('[data-confirm-guide]').click();
  await vi.waitFor(() => expect(button('[data-confirm-guide]')).toBeNull());
  expect(calls).toContain('confirm_guide');
  expect(workshop.artifacts.saved[1]).toContain('最终谁承担了费用？');
  expect(frame().srcdoc).toContain('最终谁承担了费用？');
  button('[data-regenerate-guide]').click();
  await vi.waitFor(() => expect(button('[data-replace-guide]')?.disabled).toBe(false));
  expect(button('[data-confirm-guide]').textContent).toContain('保留右侧手改稿');
  expect(frame().srcdoc).toContain('最终谁承担了费用？');
  expect(workshop.artifacts.saved[1]).toContain('最终谁承担了费用？');
  button('[data-replace-guide]').click();
  await vi.waitFor(() => expect(button('[data-replace-guide]')).toBeNull());
  expect(workshop.artifacts.saved[1]).not.toContain('最终谁承担了费用？');
  expect(frame().srcdoc).toContain(step.guideDraft!.扩展问题.split('\n')[0]);
}, 20000);

// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { FacilitatorVoiceController } from '../web/voice';
import type { StepNote } from '../web/types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('step one explains its role, keeps help in the conversation and preserves candidate feedback', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#step-1');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const topic = {
    fields: { 目标用户: '新生', 具体场景: '到校报到', 遇到的问题: '找不到宿舍' },
    notes: [{ value: '你好吗？', reply: '你好，我们先聊一件身边的事。', guideOnly: true }] as StepNote[],
    candidates: ['了解路线', '判断方向', '寻求帮助'],
  };
  const workshop = {
    id: 'test', title: '第一次报到', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps: [topic, ...Array.from({ length: 5 }, () => ({ fields: {}, notes: [], ideas: { phase: 'start' } }))],
    artifacts: { saved: [], drafts: [] }, report: {},
  };
  const requests: string[] = [];
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/action') || url.endsWith('/message')) requests.push(url);
    if (url.endsWith('/message')) {
      const reply = '用户是亲身经历这件事的人。这里是来报到的新生。';
      topic.notes.push({ value: JSON.parse(String(init?.body)).message, reply, guideOnly: true });
      return Response.json({ workshop, reply });
    }
    return Response.json({ ok: true, models: [], mode: 'cloud-web', workshops: [], active: workshop, workshop });
  });
  const speak = vi.spyOn(FacilitatorVoiceController.prototype, 'speakText').mockResolvedValue(undefined);
  const button = (id: string) => document.querySelector<HTMLButtonElement>(id)!;
  await import('../web/main');
  await vi.waitFor(() => expect(button('#btn-voice-replay-top')).toBeTruthy());
  expect(document.querySelector('#notes-slot [data-guide-only]')?.textContent).toContain('未计入命题');
  const welcome = document.querySelector('#conversation > .turn p:last-child')?.textContent;
  expect(welcome).toContain('随时可以问我');
  button('#btn-voice-replay-top').click();
  expect(speak).toHaveBeenCalledWith(welcome, expect.any(Number));
  const draft = document.querySelector<HTMLTextAreaElement>('.topic-choices .iter-textarea')!;
  draft.value = '想关注宿舍区入口';
  draft.dispatchEvent(new Event('input', { bubbles: true }));
  const input = document.querySelector<HTMLTextAreaElement>('#chat-input')!;
  input.value = '用户是什么意思？';
  button('#btn-send').click();
  await vi.waitFor(() => expect(document.querySelectorAll('[data-guide-only]')).toHaveLength(2));
  expect(document.querySelector('#notes-slot')?.textContent).toContain('这里是来报到的新生');
  expect(document.querySelectorAll('[data-pick-candidate]')).toHaveLength(3);
  expect(document.querySelector<HTMLTextAreaElement>('.topic-choices .iter-textarea')?.value).toBe('想关注宿舍区入口');
  expect(button('#btn-confirm-step').parentElement?.hidden).toBe(true);
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatch(/steps\/0\/message$/);
}, 30_000);

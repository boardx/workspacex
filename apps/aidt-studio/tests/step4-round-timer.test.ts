// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import * as activity from '../web/activity';
import { setLang } from '../web/i18n';
import { activityRound } from '../web/step4Rounds';
import { FacilitatorVoiceController } from '../web/voice';

const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('the pinned Step 04 action starts its own round even when earlier rounds are unfinished', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#step-4');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const workshop = {
    id: 'rounds', title: '测试', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps: Array.from({ length: 6 }, () => ({ fields: {}, notes: [], ideas: { phase: 'start' } })),
    artifacts: { saved: [], drafts: [] }, report: {},
  };
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', async (_url: string, opts?: RequestInit) => {
    const body = typeof opts?.body === 'string' ? JSON.parse(opts.body) : {};
    if (body.action === 'summarize_activity') {
      Object.assign(workshop.steps[3], {
        activityLogs: [{ title: body.activityTitle, summary: '讨论总结', photoIds: body.roundPhotoIds }],
        boardPhotos: [{ id: 'earlier', name: '前一轮.jpg', dataUrl: 'data:image/png;base64,AA==' }],
      });
    }
    return Response.json({ ok: true, models: [], workshops: [], active: workshop, workshop });
  });
  const speech = vi.spyOn(FacilitatorVoiceController.prototype, 'speakText').mockResolvedValue(undefined);
  const open = vi.spyOn(activity, 'openActivityTimerModal').mockImplementation(() => {});
  await import('../web/main');
  const launch = (id: string) => {
    button(`[data-subtask-id="s4-${id}"]`).click();
    const trigger = button('#btn-step-activity-timer');
    expect(trigger.closest('[hidden]')).toBeNull();
    trigger.click();
  };
  await vi.waitFor(() => expect(button('[data-subtask-id="s4-brainstorm"]')).toBeTruthy());
  launch('brainstorm');
  expect(open).toHaveBeenCalledTimes(1);
  const second = open.mock.calls[0][0];
  expect(second.durationSeconds).toBe(1800);
  expect(second.title).toContain('第 2 轮');
  expect(second.guideTip).toContain('IDEO');
  expect(second.startVoicePrompt).toContain('第 2 轮');
  expect(second.endVoicePrompt).toContain('第 2 轮');
  expect(second.photoPrompt).toContain('白板便利贴');
  expect(second.silentPrefixSeconds).toBeUndefined();
  expect(second.phaseSwitchVoicePrompt).toBeUndefined();
  expect(document.querySelector('.step4-stage-pill.is-active')?.textContent).toContain('集体风暴');
  expect(document.querySelector('.task-strip-badge')?.textContent).toContain('0/4');

  await second.onSummarize('讨论', 30, second.title!, undefined, []);
  expect(document.querySelector('.s4-round-badge')?.textContent).toBe('第 2 轮');
  expect(document.querySelector('.s4-round-photo-thumb')).toBeNull();
  expect(document.querySelector('.task-strip-badge')?.textContent).toContain('1/4');
  expect(button('[data-subtask-id="s4-brainstorm"]').classList.contains('done')).toBe(true);
  expect(button('#btn-step-activity-timer').textContent).toContain('第 2 轮');

  launch('scamper');
  expect(open.mock.calls[1][0]).toMatchObject({
    durationSeconds: 600, title: expect.stringContaining('第 3 轮'),
    startVoicePrompt: expect.stringContaining('SCAMPER'), silentPrefixSeconds: undefined,
  });
  launch('converge');
  expect(open).toHaveBeenCalledTimes(2);
  expect(speech).toHaveBeenCalledWith(expect.stringContaining('投票'), expect.any(Number));
  launch('crazy8');
  expect(open.mock.calls[2][0]).toMatchObject({
    durationSeconds: 1080, silentPrefixSeconds: 480, title: expect.stringContaining('Crazy 8s'),
  });
});

test('saved round numbers take precedence over keywords in the title', () => {
  expect(activityRound('Round 2 · 30-Min Whiteboard Sticky-Note Brainstorming')).toBe(2);
  expect(activityRound('第 3 轮 · SCAMPER 便利贴')).toBe(3);
  expect(activityRound('Crazy 8s')).toBe(1);
  expect(activityRound('旧版小组讨论')).toBeUndefined();
});

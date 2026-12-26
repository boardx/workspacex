// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { FacilitatorVoiceController } from '../web/voice';

const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;

async function visit(step: number) {
  button(`[data-top-step="${step === 7 ? 7 : step - 1}"]`).click();
  await vi.waitFor(() => expect(location.hash).toBe(`#step-${step}`));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('step and report entry stay silent until auto intro is explicitly enabled', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html#step-1');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const workshop = {
    id: 'demo', title: '测试', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps: Array.from({ length: 6 }, () => ({ fields: {}, notes: [], ideas: { phase: 'start' } })),
    artifacts: { saved: [], drafts: [] }, report: {},
  };
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', async () => Response.json({ ok: true, vision: true, models: [], workshops: [], active: workshop, workshop }));
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const speech = vi.spyOn(FacilitatorVoiceController.prototype, 'speakText').mockResolvedValue(undefined);
  await import('../web/main');
  await vi.waitFor(() => expect(button('#btn-voice-replay-top')).toBeTruthy());
  for (let step = 2; step <= 7; step++) await visit(step);
  expect(play).not.toHaveBeenCalled();
  expect(speech).not.toHaveBeenCalled();

  button('#btn-report-intro').click();
  expect(play).toHaveBeenCalledOnce();
  await visit(1);
  expect(pause).toHaveBeenCalledOnce();
  expect(play).toHaveBeenCalledOnce();
  button('#btn-voice-auto-intro').click();
  await visit(7);
  expect(play).toHaveBeenCalledTimes(2);
  button('#btn-report-auto-intro').click();
  await visit(4);
  expect(play).toHaveBeenCalledTimes(2);
}, 20_000);

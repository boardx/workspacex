// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { CloudAidtWorkshopStore } from '../../web/lib/aidt/cloud-aidt-store';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('a failed transcript survives lobby navigation only for its own workshop, participant and frame', async () => {
  const store = new CloudAidtWorkshopStore();
  const make = (title: string) => {
    const { workshop } = store.create({ title });
    store.applyStepAction(workshop.id, 1, { action: 'confirm_guide' });
    const step = workshop.steps[1]!;
    // Local and legacy workshops can reuse participant ids.
    const participant = step.interviews[0]!;
    step.activeInterviewId = participant.id = 'int-1';
    participant.transcript = title + '已保存';
    return workshop;
  };
  const a = make('甲组');
  const b = make('乙组');
  const writes: string[] = [];
  let offline = true;
  vi.stubGlobal('scrollTo', vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string, opts?: RequestInit) => {
    const workshop = url.includes(b.id) ? b : a;
    if (url.endsWith('/action')) {
      const body = JSON.parse(String(opts?.body));
      if (body.action === 'save_interview_transcript') {
        writes.push(body.transcript);
        if (offline) return Response.json({ error: 'offline' }, { status: 503 });
      }
      store.applyStepAction(workshop.id, 1, body);
    }
    return Response.json({ ok: true, models: [], workshops: store.list().workshops, active: a, workshop });
  });
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
  const text = () => document.querySelector<HTMLTextAreaElement>('#interview-transcript')!;
  const mount = async () => {
    history.replaceState(null, '', '/_aidt/index.html?lang=zh#step-2');
    document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
    await import('../web/main');
    await vi.waitFor(() => expect(text()).toBeTruthy());
  };
  const enter = async (id: string) => {
    button('#bc-back').click();
    await vi.waitFor(() => expect(button('button[data-step="1"]')).toBeTruthy());
    button('#bc-back').click();
    const entry = `[data-enter-ws="${id}"]`;
    await vi.waitFor(() => expect(button(entry)).toBeTruthy());
    button(entry).click();
    await vi.waitFor(() => expect(button('button[data-step="1"]')).toBeTruthy());
    button('button[data-step="1"]').click();
    await vi.waitFor(() => expect(text()).toBeTruthy());
  };
  const fail = async (draft: string) => {
    text().value = draft;
    text().dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(button('#btn-s2-retry-save').hidden).toBe(false), { timeout: 3000 });
  };

  await mount();
  await fail('甲组没写入的原话');
  await enter(b.id);
  expect(text().value).toBe('乙组已保存');
  expect(button('#btn-s2-retry-save').hidden).toBe(true);
  await enter(a.id);
  expect(text().value).toBe('甲组没写入的原话');
  expect(button('#btn-s2-retry-save').hidden).toBe(false);
  offline = false;
  button('#btn-add-interviewee').click();
  await vi.waitFor(() => expect(document.activeElement).toBe(button('#btn-s2-retry-save')));
  expect(writes).toHaveLength(1);
  expect(a.steps[1]!.interviews[0]!.transcript).toBe('甲组已保存');
  button('#btn-s2-retry-save').click();
  await vi.waitFor(() => expect(button('#btn-s2-retry-save').hidden).toBe(true));
  button('#btn-add-interviewee').click();
  await vi.waitFor(() => {
    expect(a.steps[1]!.interviews.length).toBe(2);
    expect(text().value).toBe('');
  });
  expect(writes).toEqual(['甲组没写入的原话', '甲组没写入的原话']);
  expect(a.steps[1]!.interviews[0]!.transcript).toBe('甲组没写入的原话');
  offline = true;
  await fail('第二位的未保存信息');
  // The host remounts the studio frame on session or account changes.
  vi.resetModules();
  await mount();
  expect(text().value).toBe('');
  expect(button('#btn-s2-retry-save').hidden).toBe(true);
}, 30000);

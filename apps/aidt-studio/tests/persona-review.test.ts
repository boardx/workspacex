// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

test('persona review counts completed cards, protects existing work and removes unusable HMW options', async () => {
  setLang('zh');
  history.replaceState(null, '', '/_aidt/index.html?lang=zh#step-3');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const workshop = {
    id: 'explore', title: '讨论', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps: Array.from({ length: 6 }, () => ({ fields: {}, notes: [], ideas: { phase: 'start' } })),
    artifacts: { saved: [], drafts: [] }, report: {},
  };
  Object.assign(workshop.steps[1], { interviews: [{ id: 'a', selectedQuote: '人太多', behavior: '问路' }, { id: 'b' }] });
  Object.assign(workshop.steps[2], { personaCandidates: [{ id: 'guest', name: '访客', version: 2 }] });
  const actions: string[] = [];
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', async (_url: string, opts?: RequestInit) => {
    const body = typeof opts?.body === 'string' ? JSON.parse(opts.body) : {};
    if (body.action) actions.push(body.action);
    if (body.action === 'confirm_personas_stage') Object.assign(workshop.steps[2], {
      personaConfirmed: true, hmwOriginal: '如何问路？', hmwRewrites: [' 如何问路？ ', '', '如何缩短换乘？'],
      hmwChoice: '如何缩短换乘？',
    });
    return Response.json({ ok: true, models: [], workshops: [], active: workshop, workshop });
  });
  await import('../web/main');
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
  await vi.waitFor(() => expect(button('[data-discovery-progress]')?.textContent).toContain('1/2'));
  Array.from(document.querySelectorAll('button')).find(el => el.textContent?.includes('重新综合'))!.click();
  button('.modal-dialog [data-cancel]').click();
  await Promise.resolve();
  expect(actions).not.toContain('synthesize_personas');
  button('#btn-s3-confirm-personas').click();
  const options = () => document.querySelectorAll<HTMLButtonElement>('[data-pick-hmw]');
  await vi.waitFor(() => expect(options()).toHaveLength(2));
  expect(options()[0].disabled).toBe(false);
  expect(options()[1].getAttribute('aria-pressed')).toBe('true');
  options()[1].click();
  expect(actions).not.toContain('choose_hmw');
}, 15000);

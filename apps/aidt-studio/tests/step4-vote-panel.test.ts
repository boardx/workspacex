// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { setLang } from '../web/i18n';
import { bindRequiredVoteNotes, bindVotePhoto, editedVoteRank, voteNoteKey } from '../web/step4Vote';
import type { TopIdeaCard } from '../web/types';

const cards = ['快速导航', '盲文地图', '触觉提示'].map((title, i) => ({
  rank: i + 1, id: 'idea-' + i, title, rawInput: title, description: title,
  validationGoal: '', usageScenario: '', source: '', hmwFit: '',
}));

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  document.body.replaceChildren();
  setLang('zh');
});

test('required notes trim duplicates, focus the first invalid rank and clear warnings during correction', () => {
  setLang('en');
  const grid = document.createElement('div');
  const inputs = cards.map(() => document.createElement('input'));
  grid.append(...inputs);
  document.body.append(grid);
  inputs[0].value = 'Audio';
  inputs[1].value = ' Audio ';
  const validate = bindRequiredVoteNotes(grid, inputs);
  expect(validate()).toBe(false);
  expect(document.activeElement).toBe(inputs[1]);
  expect(document.querySelector('[role=status]')?.textContent).toContain('1/3');
  inputs[1].value = 'Map';
  inputs[1].dispatchEvent(new Event('input'));
  expect(inputs[1].getAttribute('aria-invalid')).toBe('false');
  expect(validate()).toBe(false);
  expect(document.activeElement).toBe(inputs[2]);
  inputs[2].value = 'Vibration';
  expect(validate()).toBe(true);
  expect(document.querySelector('[role=status]')?.textContent).toContain('3/3');
});

test('photo picker has one focus target and respects locked votes', () => {
  for (const disabled of [false, true]) {
    const zone = document.createElement('div');
    const input = document.createElement('input');
    input.type = 'file';
    zone.append(input);
    const click = vi.spyOn(input, 'click');
    bindVotePhoto(zone, input, 'Top 3', disabled);
    expect(zone.tabIndex).toBe(disabled ? -1 : 0);
    expect(input.tabIndex).toBe(-1);
    for (const key of ['Enter', ' ', 'Tab']) zone.dispatchEvent(new KeyboardEvent('keydown', { key }));
    expect(click).toHaveBeenCalledTimes(disabled ? 0 : 2);
  }
});

test('editing any rank invalidates the selection, ignoring other workshops and unchanged legacy titles', () => {
  const legacy: TopIdeaCard[] = cards.map(card => ({ ...card, rawInput: '' }));
  const drafts = { [voteNoteKey('a', 1)]: ' 快速导航 ', [voteNoteKey('b', 2)]: 'new' };
  expect(editedVoteRank('a', legacy, drafts)).toBeUndefined();
  expect(editedVoteRank('b', legacy, drafts)).toBe(2);
  expect(editedVoteRank('a', cards, { [voteNoteKey('a', 3)]: '' })).toBe(3);
});

test('right panel regeneration uses all live vote drafts after switching rounds', async () => {
  history.replaceState(null, '', '/_aidt/index.html?lang=zh#step-4');
  document.body.innerHTML = '<header id="topbar"></header><aside id="engine-drawer"></aside><main id="app"></main>';
  const workshop = {
    id: 'group', title: '讨论', engine: { lang: 'zh', model: 'test', port: 11434 },
    steps: Array.from({ length: 6 }, (_, i) => ({
      fields: {}, notes: [], ideas: { phase: 'start', requiresVoteNotes: i === 3 },
      top3Cards: i === 3 ? cards : undefined,
    })),
    artifacts: { saved: [], drafts: [] }, report: {},
  };
  const actions: unknown[] = [];
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', async (_: string, opts?: RequestInit) => {
    const body = typeof opts?.body === 'string' ? JSON.parse(opts.body) : {};
    if (body.action) actions.push(body);
    return Response.json({ ok: true, models: [], workshops: [], active: workshop, workshop });
  });
  await import('../web/main');
  const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!;
  const stages = () => document.querySelectorAll<HTMLButtonElement>('.step4-stage-pill');
  await vi.waitFor(() => expect(stages().length).toBe(4));
  stages()[3].click();
  expect(document.querySelector('.step4-stepper')).toBeNull();
  expect(document.activeElement).toBe(document.querySelector('.top3-raw-input'));
  expect(document.querySelector<HTMLTextAreaElement>('#chat-input')!.placeholder).toContain('三条点子');
  const changed = document.querySelectorAll<HTMLInputElement>('.top3-raw-input')[1];
  changed.value = ' 实地讲解 ';
  changed.dispatchEvent(new Event('input'));
  button('[data-pick-right-proto="idea-0"]').click();
  expect(actions).toHaveLength(0);
  expect(document.activeElement).toBe(changed);
  stages()[1].click();
  expect(document.querySelector('.top3-raw-input')).toBeNull();
  button('#btn-s4-right-gen-protos').click();
  await vi.waitFor(() => expect(button('#btn-gen-top3-cards')?.disabled).toBe(false));
  expect(actions).toEqual([expect.objectContaining({
    action: 'generate_top3_idea_cards', rawInputs: ['快速导航', '实地讲解', '触觉提示'],
  })]);
}, 15000);
